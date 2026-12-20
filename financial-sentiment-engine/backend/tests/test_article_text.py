"""L9 / M8: article text extraction for the India import and for summaries."""
from app import article

BODY = ("Reliance Industries reported a 12 percent rise in quarterly profit on Friday, helped by its retail and "
        "telecom arms, while refining margins stayed under pressure. ")


def test_prefers_article_element_and_drops_boilerplate():
    html = f"""<html><head><script>var x = 'not text';</script></head><body>
      <nav><p>Home | Markets | Sign in to your account to continue reading</p></nav>
      <p>We use cookies to improve your experience. Accept all cookies.</p>
      <article><h1>Headline</h1><p>{BODY}</p><p>{BODY}</p><p>Subscribe to our newsletter</p></article>
      <footer><p>Copyright 2026 Example Media. All rights reserved worldwide forever.</p></footer>
    </body></html>"""
    text = article.extract_article_text(html)
    assert text.startswith("Reliance Industries reported")
    assert "cookies" not in text and "Subscribe" not in text and "Copyright" not in text and "var x" not in text
    assert "  " not in text and "\n" not in text


def test_falls_back_to_largest_paragraph_block():
    html = f"""<div class="sidebar"><p>{"Related: other stories you may like to read today. " * 2}</p></div>
               <div class="story"><p>{BODY}</p><p>{BODY}</p><p>{BODY}</p></div>"""
    text = article.extract_article_text(html)
    assert text.count("Reliance Industries") == 3 and "Related" not in text


def test_empty_page():
    assert article.extract_article_text("<html><body><div>tiny</div></body></html>") == ""


def test_news_title_new_and_old_format():
    assert article.news_title({"content": {"title": "  New  format "}}) == "New format"
    assert article.news_title({"title": "Old format"}) == "Old format"
    assert article.news_title({"content": {}}) is None
