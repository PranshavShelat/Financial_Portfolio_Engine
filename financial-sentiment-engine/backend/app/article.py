"""Fetching news articles for the model: an SSRF guard for user-supplied URLs and article-body extraction."""
import ipaddress
import re
import socket
from typing import Optional
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup

MAX_BYTES = 3 * 1024 * 1024
MAX_REDIRECTS = 5
TIMEOUT = 10

_WS = re.compile(r"\s+")
# Lines that are page furniture, not article text.
_BOILERPLATE = re.compile(
    r"cookie|subscribe|newsletter|sign (in|up)|log ?in|all rights reserved|enable javascript|advertisement|"
    r"privacy policy|terms of (use|service)|your browser|ad blocker|read more|click here|follow us|"
    r"download the app|copyright|©",
    re.I,
)


class FetchError(Exception):
    """The URL can't be used or fetched. `status` is the HTTP status to answer with; the message is safe to show."""
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def collapse(text: str) -> str:
    return _WS.sub(" ", text or "").strip()


def _blocked(ip: ipaddress._BaseAddress) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return (ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved
            or ip.is_unspecified or not ip.is_global)


def check_public_url(url: str) -> str:
    """The URL, if it is http(s) and every address its host resolves to is public. Raises FetchError(400) for
    other schemes and for private, loopback, link-local (cloud metadata) or otherwise internal addresses."""
    try:
        parts = urlsplit((url or "").strip())
        port = parts.port
    except ValueError:
        raise FetchError(400, "That isn't a valid link.")
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise FetchError(400, "Only http and https links can be summarized.")
    host = parts.hostname
    try:
        infos = socket.getaddrinfo(host, port or (443 if parts.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except (socket.gaierror, UnicodeError):
        raise FetchError(400, f"Couldn't find the site {host}.")
    for info in infos:
        try:
            ip = ipaddress.ip_address(info[4][0].split("%")[0])
        except ValueError:
            raise FetchError(400, "That link points to an address that can't be used.")
        if _blocked(ip):
            raise FetchError(400, "That link points to a private or internal address, which can't be summarized.")
    return parts.geturl()


def fetch_public_html(url: str, http_get=None) -> str:
    """GET a public page, re-checking every redirect hop with check_public_url. At most MAX_BYTES are read."""
    if http_get is None:
        from curl_cffi import requests as curl_requests

        def http_get(u):
            return curl_requests.get(u, impersonate="chrome", timeout=TIMEOUT, allow_redirects=False, stream=True)

    current = url
    for _ in range(MAX_REDIRECTS + 1):
        current = check_public_url(current)
        try:
            resp = http_get(current)
        except Exception as e:
            print(f"Article fetch failed for {current}: {type(e).__name__}: {e}")
            raise FetchError(502, "Couldn't download the article. The site may be down or blocking automated readers.")
        status = getattr(resp, "status_code", 0)
        if status in (301, 302, 303, 307, 308):
            location = resp.headers.get("location") or resp.headers.get("Location")
            _close(resp)
            if not location:
                raise FetchError(502, "The site redirected without saying where to.")
            current = urljoin(current, location)
            continue
        if status >= 400:
            _close(resp)
            raise FetchError(502, f"The site refused to send the article (HTTP {status}).")
        return _read_capped(resp)
    raise FetchError(502, "The link redirects too many times.")


def _read_capped(resp) -> str:
    if hasattr(resp, "iter_content"):
        buf = bytearray()
        for chunk in resp.iter_content():
            buf.extend(chunk)
            if len(buf) > MAX_BYTES:
                break
        _close(resp)
        encoding = getattr(resp, "encoding", None) or "utf-8"
        try:
            return bytes(buf[:MAX_BYTES]).decode(encoding, errors="replace")
        except LookupError:
            return bytes(buf[:MAX_BYTES]).decode("utf-8", errors="replace")
    return (resp.text or "")[:MAX_BYTES]


def _close(resp):
    try:
        resp.close()
    except Exception:
        pass


def _paragraphs(root) -> list:
    out = []
    for p in root.find_all("p"):
        t = collapse(p.get_text(" "))
        if len(t) >= 40 and not (len(t) < 200 and _BOILERPLATE.search(t)):
            out.append(t)
    return out


def extract_article_text(html: str) -> str:
    """The article body as one line of text: the <article> element's paragraphs when there is one, otherwise the
    largest block of sibling <p> paragraphs. Navigation, scripts and short boilerplate lines are dropped."""
    soup = BeautifulSoup(html or "", "lxml")
    for tag in soup(["script", "style", "noscript", "nav", "header", "footer", "aside", "form", "svg", "button",
                     "iframe", "template"]):
        tag.decompose()

    best = ""
    for art in soup.find_all("article"):
        text = " ".join(_paragraphs(art))
        if len(text) > len(best):
            best = text
    if len(best) >= 200:
        return best

    # No usable <article>: the parent element holding the most paragraph text.
    blocks = {}
    for p in soup.find_all("p"):
        parent = p.parent
        if parent is None:
            continue
        t = collapse(p.get_text(" "))
        if len(t) >= 40 and not (len(t) < 200 and _BOILERPLATE.search(t)):
            blocks.setdefault(id(parent), []).append(t)
    if blocks:
        largest = max(blocks.values(), key=lambda ps: sum(len(x) for x in ps))
        text = " ".join(largest)
        if len(text) > len(best):
            best = text
    return best


def news_title(item: dict) -> Optional[str]:
    """Headline of a yfinance news item (new format keeps it under content.title)."""
    content = item.get("content") or {}
    return collapse(content.get("title") or item.get("title") or "") or None
