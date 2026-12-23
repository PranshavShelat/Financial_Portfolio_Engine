"""M8 / L4: summarize only fetches public http(s) pages, summarizes the article body and answers clear errors."""
import socket

import pytest

from app import main

ARTICLE = ("<html><body><nav><p>Oops, something went wrong. Skip to navigation and other menu text here.</p></nav>"
           "<article><h1>Apple beats estimates</h1>"
           + "".join(f"<p>Paragraph {i}: Apple reported record iPhone revenue and raised its dividend for investors.</p>"
                     for i in range(8))
           + "</article><footer><p>Copyright notice and terms of service links go here.</p></footer></body></html>")


class Resp:
    def __init__(self, status=200, body=ARTICLE, headers=None):
        self.status_code, self.content, self.headers, self.encoding = status, body.encode(), headers or {}, "utf-8"


@pytest.fixture
def net(monkeypatch):
    """example.com resolves to a public address, internal.test to 10.0.0.5; pages come from `pages`."""
    pages, fetched, prompts = {}, [], []
    real = socket.getaddrinfo

    def resolve(host, port, *a, **kw):
        ips = {"example.com": "93.184.216.34", "internal.test": "10.0.0.5", "meta.test": "169.254.169.254"}
        if host in ips:
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ips[host], port))]
        return real(host, port, *a, **kw)

    def get(url, **kw):
        fetched.append(url)
        assert kw.get("allow_redirects") is False
        return pages.get(url, Resp())

    class Llama:
        def chat(self, model, messages):
            prompts.append(messages[0]["content"])
            return {"message": {"content": "Apple did well."}}

    monkeypatch.setattr(socket, "getaddrinfo", resolve)
    monkeypatch.setattr(main.requests, "get", get)
    monkeypatch.setattr(main, "llama_client", Llama(), raising=False)
    return pages, fetched, prompts


def summarize(client, url):
    return client.post("/api/summarize", json={"url": url})


def test_article_body_is_summarized(client, net):
    _, _, prompts = net
    r = summarize(client, "https://example.com/news")
    assert r.status_code == 200 and r.json() == {"summary": "Apple did well."}
    assert "record iPhone revenue" in prompts[0] and "Oops" not in prompts[0] and "Copyright" not in prompts[0]


@pytest.mark.parametrize("url", ["http://localhost:8000/health", "http://127.0.0.1/", "http://[::1]/",
                                 "http://internal.test/", "http://meta.test/latest/meta-data", "file:///etc/passwd",
                                 "ftp://example.com/x", "not a url"])
def test_internal_and_non_http_urls_are_refused(client, net, url):
    _, fetched, _ = net
    r = summarize(client, url)
    assert r.status_code == 400 and fetched == []


def test_redirect_to_internal_is_refused(client, net):
    pages, fetched, _ = net
    pages["https://example.com/r"] = Resp(302, "", {"location": "http://internal.test/admin"})
    assert summarize(client, "https://example.com/r").status_code == 400
    assert fetched == ["https://example.com/r"]


def test_short_page_is_422(client, net):
    pages, _, prompts = net
    pages["https://example.com/thin"] = Resp(body="<html><p>Subscribe to read.</p></html>")
    r = summarize(client, "https://example.com/thin")
    assert r.status_code == 422 and "article text" in r.json()["detail"] and prompts == []


def test_upstream_error_is_502_and_model_down_is_503(client, net, monkeypatch):
    pages, _, _ = net
    pages["https://example.com/gone"] = Resp(404, "")
    assert summarize(client, "https://example.com/gone").status_code == 502

    class Down:
        def chat(self, **kw):
            raise ConnectionError("refused")
    monkeypatch.setattr(main, "llama_client", Down())
    r = summarize(client, "https://example.com/news")
    assert r.status_code == 503 and "refused" not in r.json()["detail"]
