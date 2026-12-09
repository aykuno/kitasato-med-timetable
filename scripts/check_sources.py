"""Compare documents published on Kitasato's public timetable pages."""

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from hashlib import sha256
from http.client import HTTPException
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import sys
import unicodedata
from urllib.parse import quote, unquote, urljoin, urlsplit
from urllib.error import HTTPError
from urllib.request import Request, urlopen


MEDICINE = "https://www.kitasato-u.ac.jp/med/visitor/student.html"
GENERAL = "https://www.kitasato-u.ac.jp/clas/education/curriculum.html"
MEDICINE_LABEL = re.compile(r"時間[表割]|学部暦|補講|休講|授業時間について|年間模擬試験日程|臨床実習配置表")
PRIVATE_LABEL = re.compile(r"個人|氏名|名簿|クラス分け|クラスコード|学内限定|教職員用")
DRIVE_ID = re.compile(r"/file/d/([\w-]+)/view/?$")
OFFICIAL_PDF = re.compile(r"\.pdf$|/albums/abm\.php$")
HOSTS = {
    "www.kitasato-u.ac.jp", "sites.google.com", "drive.google.com",
    "drive.usercontent.google.com", "lh3.googleusercontent.com", "accounts.google.com",
}
BASELINE = Path(__file__).with_name("official-sources.json")
MAX_BYTES = 18 * 1024 * 1024
READ_ERRORS = (OSError, ValueError, HTTPException)


def clean(text):
    return " ".join(unicodedata.normalize("NFKC", text).replace("〜", "～").split())


def digest(data):
    return sha256(data).hexdigest()


class Page(HTMLParser):
    def __init__(self, raw):
        super().__init__()
        self.links = []
        self.redirect = None
        self.anchor = None
        self.feed(raw.decode("utf-8"))

    def handle_starttag(self, tag, attributes):
        values = dict(attributes)
        if tag == "a" and values.get("href"):
            self.anchor = (values["href"], values.get("aria-label"), [])
        if tag == "meta" and (values.get("http-equiv") or "").lower() == "refresh":
            match = re.search(r"\burl=(.+)", values.get("content", ""), re.I)
            if match:
                self.redirect = match[1].strip().strip("\"'")

    def handle_data(self, text):
        if self.anchor is not None:
            self.anchor[2].append(text)

    def handle_endtag(self, tag):
        if tag == "a" and self.anchor is not None:
            href, label, parts = self.anchor
            self.links.append((href, clean(label or "".join(parts))))
            self.anchor = None


def get(url):
    if urlsplit(url).scheme != "https" or urlsplit(url).hostname not in HOSTS:
        raise ValueError("公式サイト以外のURL")
    encoded = quote(url, safe=":/?&=%+#,;~@")
    request = Request(encoded, headers={
        "User-Agent": "Kitasato timetable source checker (public releases)",
        "Cache-Control": "no-cache",
    })
    for attempt in range(2):
        try:
            with urlopen(request, timeout=16) as response:
                final = urlsplit(response.url)
                if final.scheme != "https" or final.hostname not in HOSTS - {"accounts.google.com"}:
                    raise ValueError("公開資料にアクセスできません")
                body = response.read(MAX_BYTES + 1)
            break
        except HTTPError as error:
            if attempt or error.code < 500:
                raise
        except (OSError, HTTPException):
            if attempt:
                raise
    if not body or len(body) > MAX_BYTES:
        raise ValueError("資料のサイズが処理範囲外")
    return body


def medical_sources():
    found = {}
    for href, title in Page(get(MEDICINE)).links:
        url = urljoin(MEDICINE, href)
        address = urlsplit(url)
        if (address.hostname == "www.kitasato-u.ac.jp" and address.path.startswith("/med/")
                and OFFICIAL_PDF.search(address.path) and MEDICINE_LABEL.search(title)
                and not PRIVATE_LABEL.search(title)):
            found[url] = {"title": title, "kind": "pdf", "index": MEDICINE}
    if not any(re.search(r"第[1-6]学年.*時間[表割]", item["title"]) for item in found.values()):
        raise ValueError("医学部の学年別時間表を発見できません")
    return found


def general_sources():
    index = Page(get(GENERAL)).redirect
    if not index or not re.match(r"https://sites\.google\.com/st\.kitasato-u\.ac\.jp/", index):
        raise ValueError("一般教育部の公式授業情報ページを特定できません")
    home = Page(get(index))
    pages = {}
    for href, title in home.links:
        url = urljoin(index, href)
        if (urlsplit(url).hostname == "sites.google.com"
                and re.search(r"/(?:時間割|休講補講教室変更|授業開始までに確認すること)$", unquote(url))):
            pages[url] = title
    if not pages:
        raise ValueError("一般教育部の時間割・補講ページを発見できません")
    found = {}
    errors = {}
    for url, page_title in pages.items():
        is_hours = unquote(url).endswith("/授業開始までに確認すること")
        if is_hours:
            found[url] = {"title": page_title or "一般教育部 講義時間", "kind": "hours", "index": index}
            continue
        try:
            links = Page(get(url)).links
        except READ_ERRORS as error:
            errors[url] = str(error)
            continue
        for href, title in links:
            address = urlsplit(href)
            match = DRIVE_ID.fullmatch(address.path) if address.hostname == "drive.google.com" else None
            if match and title and not PRIVATE_LABEL.search(title) and (
                    re.fullmatch(r"[月火水木金土日](?:曜日)?", title)
                    or re.search(r"補講|休講|教室変更|時間割", title)):
                found[f"https://drive.google.com/file/d/{match[1]}/view"] = {
                    "title": title, "kind": "drive", "index": url,
                }
    return found, errors


def pdf_state(body, path):
    if not body.startswith(b"%PDF-"):
        raise ValueError("PDFが取得できません")
    path.with_suffix(".pdf").write_bytes(body)
    result = subprocess.run(["pdftotext", "-layout", "-enc", "UTF-8", "-", "-"],
                            input=body, capture_output=True, check=True)
    layout = result.stdout.decode("utf-8")
    path.with_suffix(".txt").write_text(layout)
    pages = layout.removesuffix("\f").split("\f")
    return {"sha256": digest(body), "pages": [digest(clean(page).encode()) for page in pages]}


def drive_state(url, path):
    file_id = DRIVE_ID.fullmatch(urlsplit(url).path)[1]
    try:
        body = get(f"https://drive.google.com/uc?export=download&id={file_id}")
    except READ_ERRORS:
        body = b""
    if body.startswith(b"%PDF-"):
        return pdf_state(body, path)
    # Some public files offer a preview and disable anonymous downloads.
    viewer = get(url + "?usp=sharing").decode("utf-8")
    match = re.search(r'\bitemJson:\s*(\[)', viewer)
    if not match:
        raise ValueError("Google Driveの公開プレビューを確認できません")
    item = json.JSONDecoder().raw_decode(viewer[match.start(1):])[0]
    if len(item) <= 14 or item[11] != "application/pdf":
        raise ValueError("Google Driveの公開PDFを確認できません")
    thumb = get(f"https://drive.google.com/thumbnail?id={file_id}&sz=w1200")
    if not thumb.startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff", b"RIFF")):
        raise ValueError("Google Driveのプレビュー画像を確認できません")
    return {"driveTitle": item[1], "pageCount": item[14], "previewSha256": digest(thumb)}


def inspect(url, entry, directory):
    path = directory / digest(url.encode())[:16]
    if entry["kind"] == "drive":
        state = drive_state(url, path)
    elif entry["kind"] == "hours":
        page = get(url).decode("utf-8")
        # Google Sites injects shifting tokens and diagnostics outside the visible content.
        text = clean(re.sub(r"<[^>]+>", " ", re.sub(r"<(script|style)\b.*?</\1>", "", page, flags=re.S | re.I)))
        match = re.search(r"講義時間.{0,1600}", text)
        if not match:
            raise ValueError("一般教育部の講義時間を確認できません")
        state = {"sha256": digest(match[0].encode())}
    else:
        state = pdf_state(get(url), path)
    return {**entry, **state}


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--output", type=Path, required=True, help="一時出力先。PDFはここにのみ保存")
    ns = args.parse_args()
    ns.output.mkdir(parents=True, exist_ok=True)
    previous = json.loads(BASELINE.read_text()) if BASELINE.exists() else {}
    current, errors = {}, {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        indexes = {pool.submit(fn): fn for fn in (medical_sources, general_sources)}
        sources = {url: {key: item[key] for key in ("title", "kind", "index")}
                   for url, item in previous.items() if item["index"] is None}
        for future in as_completed(indexes):
            try:
                result = future.result()
                if indexes[future] is general_sources:
                    result, issues = result
                    errors.update(issues)
                sources.update(result)
            except READ_ERRORS as error:
                errors[MEDICINE if indexes[future] is medical_sources else GENERAL] = str(error)
        documents = {pool.submit(inspect, url, entry, ns.output): url for url, entry in sources.items()}
        for future in as_completed(documents):
            url = documents[future]
            try:
                current[url] = future.result()
            except (*READ_ERRORS, subprocess.CalledProcessError) as error:
                errors[url] = str(error)
    changes = {url: ("replaced" if url in previous else "new")
               for url, value in sorted(current.items()) if previous.get(url) != value}
    missing = sorted(set(previous) - set(sources))
    (ns.output / "sources.json").write_text(
        json.dumps(current, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
    (ns.output / "changes.json").write_text(
        json.dumps({"changed": changes, "unlisted": missing, "errors": errors},
                   ensure_ascii=False, indent=2, sort_keys=True) + "\n")
    print(f"取得 {len(current)} 件 / 差分 {len(changes)} 件 / 掲載終了候補 {len(missing)} 件 / 取得失敗 {len(errors)} 件")
    return int(bool(errors))


if __name__ == "__main__":
    sys.exit(main())
