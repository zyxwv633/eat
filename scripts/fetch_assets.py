#!/usr/bin/env python3
"""
Fetch official restaurant logos and venue/food cover photos for Where to Eat,
saving verified local files under assets/logos/ and assets/photos/ plus assets/manifest.json.
"""

from __future__ import annotations

import concurrent.futures
import json
import re
import ssl
import struct
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / "assets"
LOGOS_DIR = ASSETS_DIR / "logos"
PHOTOS_DIR = ASSETS_DIR / "photos"

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

# Verified official domains for the 64 restaurants
OFFICIAL_DOMAINS: dict[str, str] = {
    "sweetgreen": "sweetgreen.com",
    "the-melt": "themelt.com",
    "starbird": "starbirdchicken.com",
    "house-of-bagels": "houseofbagels.com",
    "pokeworks": "pokeworks.com",
    "starbucks": "starbucks.com",
    "pizza-my-heart": "pizzamyheart.com",
    "siam-station": "siamstationthaistfood.com",
    "boudin-bakery-cafe": "boudinbakery.com",
    "howie-s-artisan-pizza": "howiesartisanpizza.com",
    "corazon": "corazonsv.com",
    "hironori-craft-ramen": "hironoricraftramen.com",
    "fibbar-magees": "fibbarmagees.com",
    "tomatina": "tomatina.com",
    "oren-s-hummus": "orenshummus.com",
    "rustic-house-oyster-bar": "rustichouselosaltos.com",
    "a-slice-of-new-york": "asliceofny.com",
    "the-stand": "thestand.com",
    "peet-s-coffee": "peets.com",
    "state-of-mind-public-house": "stateofmindpublichouse.com",
    "italico": "italicorestaurant.com",
    "old-greenwood-bbq": "oldgreenwoodbbq.com",
    "pacific-catch": "pacificcatch.com",
    "asian-box": "asianbox.com",
    "bae": "toasttab.com",
    "mom-s-biriyani": "momsbiriyani.com",
    "the-penny-ice-creamery": "thepennyicecreamery.com",
    "falafel-stop": "falafelstop.com",
    "alpine-inn": "alpineinnpv.com",
    "doppio-zero": "doppiozero.com",
    "bistro-siam": "bistrosiamca.com",
    "the-country-gourmet": "country-gourmet.com",
    "the-refuge": "refugesc.com",
    "chipotle": "chipotle.com",
    "p-f-chang-s": "pfchangs.com",
    "holder-s-country-inn": "holderscountryinn.com",
    "fattoria-e-mare": "fattoriaemare.com",
    "ginger-cafe": "gingercafe.net",
    "metro-city": "metrocitysunnyvale.com",
    "yard-house": "yardhouse.com",
    "vesta": "vestarwc.com",
    "zanotto-s": "zanottos.com",
    "true-food-kitchen": "truefoodkitchen.com",
    "hash-house": "hashesandbrews.com",
    "klein-s-deli": "flysfo.com",
    "johnny-sanny-s": "facebook.com",
    "pinkberry": "pinkberry.com",
    "blue-line-pizza": "bluelinepizza.com",
    "ike-s-love-and-sandwiches": "ikessandwich.com",
    "amber-india": "amber-india.com",
    "lazy-dog-restaurant": "lazydogrestaurants.com",
    "cascal-restaurant": "cascalmv.com",
    "the-counter": "thecounter.com",
    "steins-beer-garden": "steinsbeergarden.com",
    "oak-and-rye": "oakandryepizza.com",
    "the-old-siam": "theoldsiam.com",
    "vin-santo": "vinsantoristorante.com",
    "greek-spot": "greekspotsv.com",
    "stella-alpina-osteria": "stellaalpinaosteria.com",
    "chez-tj": "cheztj.com",
    "zareen-s": "zareensrestaurant.com",
    "prot-g": "protegepaloalto.com",
    "mister-jiu-s": "misterjius.com",
    "tartine-bakery": "tartinebakery.com",
}

SSL_CTX = ssl.create_default_context()


def fetch_bytes(url: str, timeout: int = 8) -> tuple[bytes, str, str]:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,image/webp,image/png,image/*;q=0.9,*/*;q=0.8",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as resp:
        data = resp.read(3_500_000)
        ct = (resp.headers.get("Content-Type") or "").lower()
        return data, ct, resp.geturl()


def sniff_image(data: bytes, ct: str = "") -> tuple[str | None, int, int]:
    """Return (ext, width, height) for PNG/JPEG/WebP/GIF/SVG, or (None, 0, 0)."""
    if not data or len(data) < 24:
        return None, 0, 0
    if data[:8] == b"\x89PNG\r\n\x1a\n" and len(data) >= 24:
        w, h = struct.unpack(">II", data[16:24])
        return "png", w, h
    if data[:3] == b"\xff\xd8\xff":
        # Parse JPEG SOF markers for dimensions
        idx = 2
        w = h = 0
        while idx + 9 < len(data):
            if data[idx] != 0xFF:
                idx += 1
                continue
            marker = data[idx + 1]
            if marker in (0xC0, 0xC1, 0xC2, 0xC3):
                h, w = struct.unpack(">HH", data[idx + 5 : idx + 9])
                break
            if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
                idx += 2
                continue
            seg_len = struct.unpack(">H", data[idx + 2 : idx + 4])[0]
            idx += 2 + seg_len
        return "jpg", w, h
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp", 400, 400
    if data[:6] in (b"GIF87a", b"GIF89a"):
        w, h = struct.unpack("<HH", data[6:10])
        return "gif", w, h
    if b"<svg" in data[:400].lower() or "image/svg" in ct:
        return "svg", 128, 128
    return None, 0, 0


def extract_meta_and_icons(html: str, base_url: str) -> tuple[list[str], list[str]]:
    photos: list[str] = []
    icons: list[str] = []

    # OpenGraph / Twitter image tags
    for m in re.finditer(r"<meta\b[^>]+>", html, re.I):
        tag = m.group(0)
        if re.search(r'(?:property|name)\s*=\s*["\'](?:og:image|og:image:secure_url|twitter:image)["\']', tag, re.I):
            c = re.search(r'content\s*=\s*["\']([^"\']+)["\']', tag, re.I)
            if c:
                photos.append(urllib.parse.urljoin(base_url, c.group(1).strip()))

    # Apple touch icons and high-res link icons
    for m in re.finditer(r"<link\b[^>]+>", html, re.I):
        tag = m.group(0)
        if re.search(r'rel\s*=\s*["\'][^"\']*(?:apple-touch-icon|icon)[^"\']*["\']', tag, re.I):
            h = re.search(r'href\s*=\s*["\']([^"\']+)["\']', tag, re.I)
            if h:
                href = urllib.parse.urljoin(base_url, h.group(1).strip())
                if "apple-touch-icon" in tag.lower():
                    icons.insert(0, href)
                else:
                    icons.append(href)

    # Also inspect <img ...> tags whose src/alt/class mentions logo
    for m in re.finditer(r"<img\b[^>]+>", html, re.I):
        tag = m.group(0)
        if re.search(r"(logo|brand)", tag, re.I):
            src = re.search(r'src\s*=\s*["\']([^"\']+)["\']', tag, re.I)
            if src and not src.group(1).startswith("data:"):
                icons.append(urllib.parse.urljoin(base_url, src.group(1).strip()))

    return photos, icons


def process_restaurant(r: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    rid = r["id"]
    domain = OFFICIAL_DOMAINS.get(rid)
    entry: dict[str, Any] = {
        "website": f"https://{domain}" if domain and domain not in ("facebook.com", "toasttab.com", "flysfo.com") else "",
        "logo": None,
        "photo": None,
    }
    if not domain:
        return rid, entry

    # Skip generic aggregator favicons for logo/photo
    skip_generic = domain in ("facebook.com", "toasttab.com", "flysfo.com")
    photo_candidates: list[str] = []
    icon_candidates: list[str] = []

    if not skip_generic:
        for scheme_url in (f"https://www.{domain}/", f"https://{domain}/"):
            try:
                raw_html, ct, final_url = fetch_bytes(scheme_url, timeout=7)
                if "html" in ct or b"<html" in raw_html[:600].lower():
                    entry["website"] = final_url
                    html_txt = raw_html.decode("utf-8", errors="ignore")
                    p, ic = extract_meta_and_icons(html_txt, final_url)
                    photo_candidates.extend(p)
                    icon_candidates.extend(ic)
                    break
            except Exception:
                continue

        # Add Google high-res favicon fallbacks at the end of icon candidates
        icon_candidates.append(f"https://www.google.com/s2/favicons?domain={domain}&sz=128")
        icon_candidates.append(
            f"https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://{domain}&size=128"
        )

    # Download best logo (>= 32px wide to skip generic 16x16 globe icons)
    for icon_url in icon_candidates:
        try:
            data, ct, _ = fetch_bytes(icon_url, timeout=6)
            ext, w, h = sniff_image(data, ct)
            if ext in ("png", "jpg", "webp", "svg") and (w >= 32 or ext == "svg") and len(data) >= 350:
                fname = f"{rid}.{ext}"
                (LOGOS_DIR / fname).write_bytes(data)
                entry["logo"] = f"assets/logos/{fname}"
                break
        except Exception:
            continue

    # Download best cover photo (>= 360px wide, >= 15KB, real raster photo)
    for photo_url in photo_candidates:
        if "favicon" in photo_url.lower() or "logo" in photo_url.lower():
            continue
        try:
            data, ct, _ = fetch_bytes(photo_url, timeout=8)
            ext, w, h = sniff_image(data, ct)
            if ext in ("jpg", "png", "webp") and len(data) >= 15000 and (w == 0 or w >= 360):
                fname = f"{rid}.{ext}"
                (PHOTOS_DIR / fname).write_bytes(data)
                entry["photo"] = f"assets/photos/{fname}"
                break
        except Exception:
            continue

    return rid, entry


def main() -> None:
    LOGOS_DIR.mkdir(parents=True, exist_ok=True)
    PHOTOS_DIR.mkdir(parents=True, exist_ok=True)

    data_js = (ROOT / "data.js").read_text(encoding="utf-8")
    payload = json.loads(data_js.split("window.RESTAURANT_DATA = ", 1)[1].rstrip(";\n"))
    restaurants = payload["restaurants"]

    manifest: dict[str, Any] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
        for rid, entry in pool.map(process_restaurant, restaurants):
            manifest[rid] = entry

    (ASSETS_DIR / "manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    logo_cnt = sum(1 for v in manifest.values() if v["logo"])
    photo_cnt = sum(1 for v in manifest.values() if v["photo"])
    web_cnt = sum(1 for v in manifest.values() if v["website"])
    print(f"Fetched assets for {len(manifest)} spots: {logo_cnt} logos, {photo_cnt} photos, {web_cnt} websites.")


if __name__ == "__main__":
    main()
