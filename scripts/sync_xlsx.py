#!/usr/bin/env python3
"""
Sync Favorite Restaurants Tracker (.xlsx) and optional Expenses (.xlsx)
into a zero-build static data.js snapshot for Where to Eat.
"""

from __future__ import annotations

import argparse
import datetime
import json
import re
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
EXCEL_EPOCH = datetime.date(1899, 12, 30)
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

# Explicit aliases for matching Normalized Payee (primary) / Raw Payee in Expenses -> Favorite Restaurants
EXPENSE_ALIASES: dict[str, list[str]] = {
    "A Slice of New York": ["a slice of ny", "a slice of new york", "slice of new york", "slice of ny", "asliceofnewyork"],
    "P.F. Chang's": ["pf chang", "p f chang", "p.f. chang"],
    "Oren's Hummus": ["oren s hummus", "orens hummus", "oren hummus"],
    "Howie's Artisan Pizza": ["howie s artisan", "howies artisan", "howie artisan"],
    "Peet's Coffee": ["peet s", "peets"],
    "Mom's Biriyani": ["mom s biriyani", "moms biriyani", "moms biryani", "mom s biryani", "momsbiriyani"],
    "Holder's Country Inn": ["holder s country", "holders country", "holder country"],
    "Zanotto's": ["zanotto"],
    "Klein's Deli": ["klein s deli", "kleins deli"],
    "Johnny & Sanny's": ["johnny sanny", "johnny & sanny", "johnny and sanny"],
    "Ike's Love and Sandwiches": ["ike s", "ikes"],
    "Fibbar Magees": ["fibbar"],
    "HiroNori Craft Ramen": ["hironori"],
    "State of Mind Public House": ["state of mind"],
    "Old Greenwood BBQ": ["greenwood bbq", "old greenwood"],
    "The Penny Ice Creamery": ["penny ice"],
    "The Country Gourmet": ["country gourmet"],
    "The Refuge": ["the refuge"],
    "The Melt": ["the melt", "themelt"],
    "The Stand": ["the stand"],
    "The Counter": ["the counter"],
    "The Old Siam": ["old siam"],
    "Boudin Bakery & Cafe": ["boudin"],
    "Lazy Dog Restaurant": ["lazy dog"],
    "Cascal Restaurant": ["cascal"],
    "Rustic House Oyster Bar": ["rustic house", "rustichouse"],
    "Steins Beer Garden": ["steins"],
    "Oak and Rye": ["oak and rye", "oak rye"],
    "Stella Alpina Osteria": ["stella alpina"],
    "Fattoria e Mare": ["fattoria"],
    "House of Bagels": ["house of bagels", "houseofbagels"],
    "Pizza My Heart": ["pizza my heart", "pizza my hear"],
    "Siam Station": ["siam station", "siamstati"],
    "Pokeworks": ["pokeworks", "pokewoks"],
    "Asian Box": ["asian box", "asianbox"],
    "Doppio Zero": ["doppio zero", "doppiozer"],
    "Amber India": ["amber india", "amberindi"],
    "Ginger Cafe": ["ginger cafe", "gingercaf"],
    "Metro City": ["metro city"],
    "Greek Spot": ["greek spot", "greekspot"],
    "Hash House": ["hash house", "hashes and brews"],
    "BAE": ["bae"],
}

WANT_TO_TRY_PRICE_ESTIMATES = {
    "Chez TJ": 4,
    "Protégé": 4,
    "Mister Jiu's": 3,
    "Zareen's": 2,
    "Tartine Bakery": 1,
}

LOCATION_OVERRIDES: dict[str, str] = {
    "Bistro Siam": "Santa Clara",
    "A Slice of New York": "San Jose",
}

# Curated & user-reviewed habit attributes (Service Modes, Meals, Home vs. While Traveling)
CURATED_HABIT_GUESSES: dict[str, dict[str, Any]] = {
    "Starbucks": {
        "serviceModes": ["Takeout"],
        "meals": ["Breakfast", "Snack"],
        "contexts": ["Home", "While Traveling"],
        "note": "Coffee chain with frequent airport/out-of-state stops",
        "reviewed": True,
    },
    "Peet's Coffee": {
        "serviceModes": ["Takeout"],
        "meals": ["Breakfast", "Snack"],
        "contexts": ["Home", "While Traveling"],
        "note": "Morning coffee & SFO airport stops",
        "reviewed": True,
    },
    "Klein's Deli": {
        "serviceModes": ["Takeout"],
        "meals": ["Breakfast", "Lunch", "Snack"],
        "contexts": ["While Traveling"],
        "note": "SFO Terminal / Gate 62 travel go-to",
        "reviewed": True,
    },
    "House of Bagels": {
        "serviceModes": ["Takeout"],
        "meals": ["Breakfast", "Lunch"],
        "contexts": ["Home"],
        "note": "Neighborhood bagel counter",
        "reviewed": True,
    },
    "Boudin Bakery & Cafe": {
        "serviceModes": ["Takeout", "Dine-In", "Delivery"],
        "meals": ["Breakfast", "Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Bakery & casual cafe sandwiches",
        "reviewed": True,
    },
    "Zanotto's": {
        "serviceModes": ["Takeout"],
        "meals": ["Lunch"],
        "contexts": ["Home"],
        "note": "Local market deli counter",
        "reviewed": True,
    },
    "Ike's Love and Sandwiches": {
        "serviceModes": ["Takeout"],
        "meals": ["Lunch"],
        "contexts": ["Home", "While Traveling"],
        "note": "Local sandwich counter",
        "reviewed": True,
    },
    "BAE": {
        "serviceModes": ["Takeout"],
        "meals": ["Snack"],
        "contexts": ["Home"],
        "note": "Ice cream & dessert treat",
        "reviewed": True,
    },
    "The Penny Ice Creamery": {
        "serviceModes": ["Takeout"],
        "meals": ["Snack"],
        "contexts": ["Home"],
        "note": "Artisan ice cream scoop shop",
        "reviewed": True,
    },
    "Pinkberry": {
        "serviceModes": ["Takeout"],
        "meals": ["Snack"],
        "contexts": ["Home"],
        "note": "Frozen yogurt treat",
        "reviewed": True,
    },
    "Hash House": {
        "serviceModes": ["Dine-In"],
        "meals": ["Breakfast", "Lunch", "Dinner"],
        "contexts": ["While Traveling"],
        "note": "Sit-down breakfast & diner",
        "reviewed": True,
    },
    "The Country Gourmet": {
        "serviceModes": ["Dine-In"],
        "meals": ["Breakfast", "Lunch"],
        "contexts": ["Home"],
        "note": "Sit-down brunch & breakfast",
        "reviewed": True,
    },
    "Holder's Country Inn": {
        "serviceModes": ["Dine-In"],
        "meals": ["Breakfast", "Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Sit-down diner & breakfast",
        "reviewed": True,
    },
    "Sweetgreen": {
        "serviceModes": ["Takeout"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Fast casual salads & bowls",
        "reviewed": True,
    },
    "Starbird": {
        "serviceModes": ["Takeout", "Dine-In", "Delivery"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Fast casual crispy chicken",
        "reviewed": True,
    },
    "Old Greenwood BBQ": {
        "serviceModes": ["Dine-In"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Quick casual BBQ",
        "reviewed": True,
    },
    "Falafel Stop": {
        "serviceModes": ["Takeout", "Dine-In"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Sunnyvale walk-up favorite",
        "reviewed": True,
    },
    "Mom's Biriyani": {
        "serviceModes": ["Takeout", "Delivery"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Fast casual Indian",
        "reviewed": True,
    },
    "The Melt": {
        "serviceModes": ["Takeout", "Dine-In", "Delivery"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Casual burgers & melts",
        "reviewed": True,
    },
    "The Stand": {
        "serviceModes": ["Takeout", "Dine-In"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Fast casual burgers with patio",
        "reviewed": True,
    },
    "Pokeworks": {
        "serviceModes": ["Takeout", "Delivery"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Regular poke bowls with online/delivery orders",
        "reviewed": True,
    },
    "Chipotle": {
        "serviceModes": ["Takeout", "Delivery", "Dine-In"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home", "While Traveling"],
        "note": "Frequent weekday pickup & delivery",
        "reviewed": True,
    },
    "Greek Spot": {
        "serviceModes": ["Takeout", "Delivery", "Dine-In"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Fast casual Mediterranean with delivery orders",
        "reviewed": True,
    },
    "Corazon": {
        "serviceModes": ["Takeout", "Delivery"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Casual Mexican with delivery orders",
        "reviewed": True,
    },
    "Asian Box": {
        "serviceModes": ["Takeout", "Delivery", "Dine-In"],
        "meals": ["Lunch"],
        "contexts": ["Home"],
        "note": "Weekend fast casual bowls",
        "reviewed": True,
    },
    "Pizza My Heart": {
        "serviceModes": ["Takeout", "Delivery"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Pizza by the slice & delivery",
        "reviewed": True,
    },
    "A Slice of New York": {
        "serviceModes": ["Takeout", "Delivery"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Local slice shop & DoorDash favorite",
        "reviewed": True,
    },
    "Bistro Siam": {
        "serviceModes": ["Dine-In", "Takeout"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Low-avg ($23.75) weekday Thai spot",
        "reviewed": True,
    },
    "HiroNori Craft Ramen": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Ramen shop with sit-down & delivery orders",
        "reviewed": True,
    },
    "Oren's Hummus": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Mediterranean sit-down & takeout/delivery",
        "reviewed": True,
    },
    "Siam Station": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Cupertino Thai with DoorDash & sit-down",
        "reviewed": True,
    },
    "Ginger Cafe": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Mediterranean/Persian with delivery orders",
        "reviewed": True,
    },
    "Doppio Zero": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Neapolitan pizza & Italian with delivery orders",
        "reviewed": True,
    },
    "Amber India": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Upscale Indian with sit-down & delivery",
        "reviewed": True,
    },
    "Metro City": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Dinner", "Lunch", "Breakfast"],
        "contexts": ["Home"],
        "note": "Sunnyvale pub & American with delivery",
        "reviewed": True,
    },
    "P.F. Chang's": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Frequent OLO online pickup & dine-in",
        "reviewed": True,
    },
    "Lazy Dog Restaurant": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Frequent OLO online pickup & dine-in",
        "reviewed": True,
    },
    "The Counter": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Burgers sit-down & online pickup",
        "reviewed": True,
    },
    "Blue Line Pizza": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Deep-dish & thin crust dine-in or pickup",
        "reviewed": True,
    },
    "Howie's Artisan Pizza": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Palo Alto pizza favorite",
        "reviewed": True,
    },
    "Tomatina": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Italian family dinner & pickup",
        "reviewed": True,
    },
    "The Old Siam": {
        "serviceModes": ["Dine-In", "Takeout"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Classic Sunnyvale Thai dinner",
        "reviewed": True,
        "closed": True,
    },
    "Alpine Inn": {
        "serviceModes": ["Dine-In"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Destination beer garden & burgers",
        "reviewed": True,
    },
    "Steins Beer Garden": {
        "serviceModes": ["Dine-In"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Mountain View beer garden & patio",
        "reviewed": True,
    },
    "The Refuge": {
        "serviceModes": ["Dine-In"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Pastrami sandwiches & craft beer",
        "reviewed": True,
    },
    "True Food Kitchen": {
        "serviceModes": ["Dine-In", "Takeout", "Delivery"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Stanford Shopping Center sit-down",
        "reviewed": True,
    },
    "Fibbar Magees": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner", "Lunch"],
        "contexts": ["Home"],
        "note": "Murphy Ave Irish pub",
        "reviewed": True,
    },
    "State of Mind Public House": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Los Altos pizza & gastropub",
        "reviewed": True,
    },
    "Yard House": {
        "serviceModes": ["Dine-In", "Delivery"],
        "meals": ["Dinner", "Lunch"],
        "contexts": ["Home"],
        "note": "Santana Row pub & dinner",
        "reviewed": True,
    },
    "Vesta": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner", "Lunch"],
        "contexts": ["Home"],
        "note": "Redwood City wood-fired pizza",
        "reviewed": True,
    },
    "Oak and Rye": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner", "Lunch"],
        "contexts": ["Home"],
        "note": "Los Gatos pizza & cocktails",
        "reviewed": True,
    },
    "Pacific Catch": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Sit-down seafood dinner",
        "reviewed": True,
    },
    "Rustic House Oyster Bar": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Upscale Los Altos seafood ($230 avg)",
        "reviewed": True,
    },
    "iTalico": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Upscale Palo Alto Italian ($230 avg)",
        "reviewed": True,
    },
    "Johnny & Sanny's": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Upscale Italian bistro ($192 avg)",
        "reviewed": True,
        "closed": True,
    },
    "Cascal Restaurant": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Castro St tapas & dinner ($203 avg)",
        "reviewed": True,
    },
    "Vin Santo": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Willow Glen Italian dinner ($196 avg)",
        "reviewed": True,
        "closed": True,
    },
    "Stella Alpina Osteria": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner"],
        "contexts": ["While Traveling"],
        "note": "Burlingame Italian splurge ($283 avg)",
        "reviewed": True,
    },
    "Fattoria e Mare": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner"],
        "contexts": ["While Traveling"],
        "note": "Half Moon Bay coastal trip & dinner ($307 avg)",
        "reviewed": True,
    },
    "Chez TJ": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Special occasion tasting menu",
        "reviewed": True,
        "closed": True,
    },
    "Zareen's": {
        "serviceModes": ["Takeout", "Dine-In", "Delivery"],
        "meals": ["Lunch", "Dinner"],
        "contexts": ["Home"],
        "note": "Casual dinner / quick bite",
        "reviewed": True,
    },
    "Protégé": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner"],
        "contexts": ["Home"],
        "note": "Anniversary / date night fine dining",
        "reviewed": True,
    },
    "Mister Jiu's": {
        "serviceModes": ["Dine-In"],
        "meals": ["Dinner", "Lunch"],
        "contexts": ["While Traveling"],
        "note": "SF Chinatown weekend food trip",
        "reviewed": True,
    },
    "Tartine Bakery": {
        "serviceModes": ["Takeout"],
        "meals": ["Breakfast", "Snack"],
        "contexts": ["While Traveling"],
        "note": "SF morning bakery trip",
        "reviewed": True,
    },
}


def norm_text(s: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def col_index(cell_ref: str) -> int:
    idx = 0
    for ch in cell_ref:
        if ch.isalpha():
            idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def load_shared_strings(zf: zipfile.ZipFile) -> list[str]:
    strings: list[str] = []
    if "xl/sharedStrings.xml" not in zf.namelist():
        return strings
    with zf.open("xl/sharedStrings.xml") as f:
        for _, elem in ET.iterparse(f, events=("end",)):
            if elem.tag == f"{NS}si":
                strings.append("".join(t.text or "" for t in elem.iter(f"{NS}t")))
                elem.clear()
    return strings


def get_sheet_map(zf: zipfile.ZipFile) -> dict[str, str]:
    """Return {sheet_name: archive_path} using workbook.xml + workbook.xml.rels."""
    rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
    rel_map: dict[str, str] = {}
    for rel in rels_root:
        rid = rel.attrib.get("Id", "")
        target = rel.attrib.get("Target", "")
        if target.startswith("/"):
            target = target.lstrip("/")
        elif not target.startswith("xl/"):
            target = f"xl/{target}"
        rel_map[rid] = target

    wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
    sheet_map: dict[str, str] = {}
    for sheet in wb_root.iter(f"{NS}sheet"):
        name = sheet.attrib.get("name", "")
        rid = sheet.attrib.get(
            "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id", ""
        )
        if rid in rel_map:
            sheet_map[name] = rel_map[rid]
    return sheet_map


def read_sheet_rows(
    zf: zipfile.ZipFile, sheet_path: str, strings: list[str], max_cols: int = 20
) -> list[list[str]]:
    rows: list[list[str]] = []
    with zf.open(sheet_path) as f:
        for _, elem in ET.iterparse(f, events=("end",)):
            if elem.tag == f"{NS}row":
                row_vals: dict[int, str] = {}
                max_seen = -1
                for c in elem:
                    ci = col_index(c.attrib["r"])
                    if ci >= max_cols:
                        continue
                    t = c.attrib.get("t")
                    v = c.find(f"{NS}v")
                    if v is None:
                        is_elem = c.find(f"{NS}is")
                        if is_elem is not None:
                            val = "".join(t_el.text or "" for t_el in is_elem.iter(f"{NS}t"))
                        else:
                            continue
                    elif t == "s":
                        val = strings[int(v.text)]
                    else:
                        val = v.text or ""
                    row_vals[ci] = val
                    if ci > max_seen:
                        max_seen = ci
                if max_seen >= 0:
                    row_list = [row_vals.get(i, "") for i in range(max_seen + 1)]
                    if any(cell.strip() for cell in row_list):
                        rows.append(row_list)
                elem.clear()
    return rows


def map_cuisine_groups(cuisine: str, dining_style: str) -> list[str]:
    c = cuisine.lower()
    groups: list[str] = []

    def add(tag: str) -> None:
        if tag not in groups:
            groups.append(tag)

    if "pizza" in c:
        add("Pizza")
    if "italian" in c:
        add("Italian")
    if any(k in c for k in ["burger", "melt", "american", "bbq", "chicken", "diner", "brunch", "breakfast"]):
        add("American & Burgers")
    if any(k in c for k in ["pub", "beer garden", "gastropub", "cocktails"]):
        add("Pub & Beer Garden")
    if "thai" in c:
        add("Thai")
    if any(k in c for k in ["ramen", "japanese", "poke"]):
        add("Japanese & Poke")
    if any(k in c for k in ["indian", "pakistani"]):
        add("Indian & Pakistani")
    if any(k in c for k in ["chinese", "asian"]):
        add("Chinese & Asian")
    if any(k in c for k in ["mexican", "tapas", "latin"]):
        add("Mexican & Latin")
    if any(k in c for k in ["mediterranean", "persian"]):
        add("Mediterranean")
    if "seafood" in c:
        add("Seafood")
    if any(k in c for k in ["sandwich", "deli", "bakery", "bagel"]):
        add("Sandwiches & Bakery")
    if any(k in c for k in ["salad", "healthy"]):
        add("Salads & Healthy")
    if any(k in c for k in ["coffee", "ice cream", "frozen yogurt", "dessert"]):
        add("Coffee & Dessert")
    if "french" in c:
        add("French")

    if not groups:
        if dining_style == "Dessert":
            add("Coffee & Dessert")
        elif dining_style == "Cafe / Bakery":
            add("Sandwiches & Bakery")
        else:
            add("American & Burgers")
    return groups


def parse_cities(location: str) -> list[str]:
    cities: list[str] = []
    for part in location.split("/"):
        cleaned = re.sub(r"\s*\([^)]*\)", "", part).strip()
        if cleaned and cleaned not in cities:
            cities.append(cleaned)
    return cities


def derive_price_tier(avg_spend: float | None, name: str, dining_style: str) -> tuple[int, bool]:
    if avg_spend is not None:
        if avg_spend < 35:
            return 1, False
        if avg_spend < 80:
            return 2, False
        if avg_spend < 150:
            return 3, False
        return 4, False
    if name in WANT_TO_TRY_PRICE_ESTIMATES:
        return WANT_TO_TRY_PRICE_ESTIMATES[name], True
    fallback = {"Dessert": 1, "Cafe / Bakery": 1, "Fast Casual": 2, "Sit-Down": 3}
    return fallback.get(dining_style, 2), True


def to_float(val: str) -> float | None:
    s = (val or "").replace("$", "").replace(",", "").strip()
    if not s:
        return None
    return round(float(s), 2)


def to_int(val: str) -> int | None:
    s = (val or "").replace(",", "").strip()
    if not s:
        return None
    return int(round(float(s)))


def format_excel_ym(val: str) -> str | None:
    s = (val or "").strip()
    if not s:
        return None
    if re.match(r"^\d{4}-\d{2}$", s):
        return s
    try:
        num = float(s)
        dt = EXCEL_EPOCH + datetime.timedelta(days=int(round(num)))
        return dt.strftime("%Y-%m")
    except ValueError:
        return s


def parse_restaurants(xlsx_path: Path) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    with zipfile.ZipFile(xlsx_path) as zf:
        strings = load_shared_strings(zf)
        sheet_map = get_sheet_map(zf)

        fav_sheet = sheet_map.get("Favorite Restaurants")
        wtt_sheet = sheet_map.get("Want to Try")
        summary_sheet = sheet_map.get("Summary & Insights")
        if not fav_sheet or not wtt_sheet:
            raise RuntimeError(f"Expected sheets missing in {xlsx_path}. Found: {list(sheet_map.keys())}")

        fav_rows = read_sheet_rows(zf, fav_sheet, strings, max_cols=15)
        wtt_rows = read_sheet_rows(zf, wtt_sheet, strings, max_cols=10)
        summary_rows = read_sheet_rows(zf, summary_sheet, strings, max_cols=8) if summary_sheet else []

    tracking_period = "Mar 2015 – Nov 2026"
    for r in summary_rows:
        if len(r) >= 5 and "Mar 2015" in r[4]:
            tracking_period = r[4].strip()
            break

    restaurants: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    # Favorite Restaurants
    fav_headers = fav_rows[0]
    for raw in fav_rows[1:]:
        row = {fav_headers[i]: (raw[i].strip() if i < len(raw) else "") for i in range(len(fav_headers))}
        name = row.get("Restaurant", "")
        if not name or name.lower() == "total":
            continue
        rid = slugify(name)
        if rid in seen_ids:
            rid = f"{rid}-{len(seen_ids)}"
        seen_ids.add(rid)

        dining_style = row.get("Dining Style", "Sit-Down")
        cuisine = row.get("Cuisine", "")
        location = LOCATION_OVERRIDES.get(name, row.get("Location", ""))
        avg_spend = to_float(row.get("Avg Spend / Visit", ""))
        price_tier, price_est = derive_price_tier(avg_spend, name, dining_style)

        restaurants.append(
            {
                "id": rid,
                "name": name,
                "list": "favorite",
                "status": row.get("Status", "Active Regular"),
                "diningStyle": dining_style,
                "cuisine": cuisine,
                "cuisineGroups": map_cuisine_groups(cuisine, dining_style),
                "location": location,
                "cities": parse_cities(location),
                "allTimeVisits": to_int(row.get("All-Time Visits", "")) or 0,
                "visitsLast2Yrs": to_int(row.get("Visits (Last 2 Yrs)", "")) or 0,
                "totalSpend": to_float(row.get("Total Spend", "")) or 0.0,
                "avgSpend": avg_spend,
                "priceTier": price_tier,
                "priceEstimated": price_est,
                "firstVisit": format_excel_ym(row.get("First Visit", "")),
                "lastVisit": format_excel_ym(row.get("Last Visit", "")),
                "lastVisitDate": None,
                "rating": to_int(row.get("My Rating (1-5)", "")),
                "notes": row.get("Go-To Dishes / Notes", ""),
                "recommendedBy": "",
                "occasionVibe": "",
                "tried": True,
                "dayPattern": "Any Day",
                "peakHint": "All Week",
                "dowStats": None,
                "serviceModes": ["Dine-In"],
                "meals": ["Dinner"],
                "contexts": ["Home"],
                "guessReason": "",
                "attributesReviewed": False,
            }
        )

    # Want to Try
    wtt_headers = wtt_rows[0]
    for raw in wtt_rows[1:]:
        row = {wtt_headers[i]: (raw[i].strip() if i < len(raw) else "") for i in range(len(wtt_headers))}
        name = row.get("Restaurant", "")
        if not name:
            continue
        rid = slugify(name)
        if rid in seen_ids:
            rid = f"{rid}-wtt"
        seen_ids.add(rid)

        dining_style = row.get("Dining Style", "Sit-Down")
        cuisine = row.get("Cuisine", "")
        location = LOCATION_OVERRIDES.get(name, row.get("Location", ""))
        vibe = row.get("Occasion / Vibe", "")
        tried = row.get("Tried?", "No").lower() == "yes"
        price_tier, price_est = derive_price_tier(None, name, dining_style)

        vibe_lower = vibe.lower()
        if any(k in vibe_lower for k in ["weekend", "date night", "special", "anniversary", "tasting"]):
            day_pattern = "Weekend Staple"
            peak_hint = "Weekend / Date Night"
        else:
            day_pattern = "Any Day"
            peak_hint = "Any Day"

        restaurants.append(
            {
                "id": rid,
                "name": name,
                "list": "want_to_try",
                "status": "Want to Try",
                "diningStyle": dining_style,
                "cuisine": cuisine,
                "cuisineGroups": map_cuisine_groups(cuisine, dining_style),
                "location": location,
                "cities": parse_cities(location),
                "allTimeVisits": None,
                "visitsLast2Yrs": None,
                "totalSpend": None,
                "avgSpend": None,
                "priceTier": price_tier,
                "priceEstimated": price_est,
                "firstVisit": None,
                "lastVisit": None,
                "rating": None,
                "notes": row.get("Notes", ""),
                "recommendedBy": row.get("Recommended By / Source", ""),
                "occasionVibe": vibe,
                "tried": tried,
                "dayPattern": day_pattern,
                "peakHint": peak_hint,
                "dowStats": None,
                "serviceModes": ["Dine-In"],
                "meals": ["Dinner"],
                "contexts": ["Home"],
                "guessReason": "",
                "attributesReviewed": False,
            }
        )

    meta = {
        "generatedAt": datetime.date.today().isoformat(),
        "trackingPeriod": tracking_period,
        "referenceMonth": "2026-11",
    }
    return restaurants, meta


def classify_tx_timing(account: str, dt: datetime.date) -> tuple[bool, str]:
    """
    Adjust for Fidelity Credit Card business-day posting lag (mid-2016 onward).
    Returns (is_weekend, cluster_hint) where cluster_hint is 'fri_sat', 'sun', 'weekend', or 'weekday'.
    """
    dow = dt.weekday()  # 0=Mon..6=Sun
    is_fidelity_lagged = account == "Fidelity Credit Card" and dt >= datetime.date(2016, 7, 1)
    if is_fidelity_lagged:
        if dow == 0:
            return True, "fri_sat"  # Fri/Sat charges batch-post Monday
        if dow == 1:
            return True, "sun"  # Sun (and late Sat) charges post Tuesday
        if dow in (5, 6):
            return True, "weekend"
        return False, "weekday"  # Wed/Thu/Fri postings reflect Mon-Thu transactions
    else:
        if dow == 4:
            return True, "fri_sat"
        if dow == 5:
            return True, "fri_sat"
        if dow == 6:
            return True, "sun"
        return False, "weekday"


def analyze_expenses(expenses_path: Path, restaurants: list[dict[str, Any]]) -> dict[str, Any]:
    favs = [r for r in restaurants if r["list"] == "favorite"]
    matcher_entries: list[tuple[dict[str, Any], list[str]]] = []
    for r in favs:
        keys = EXPENSE_ALIASES.get(r["name"], [norm_text(r["name"])])
        matcher_entries.append((r, keys))

    with zipfile.ZipFile(expenses_path) as zf:
        strings = load_shared_strings(zf)
        sheet_map = get_sheet_map(zf)
        tx_sheet = sheet_map.get("Transaction Union")
        if not tx_sheet:
            raise RuntimeError(f"Transaction Union sheet missing in {expenses_path}")

        overall_wknd = 0
        overall_wkdy = 0
        overall_wknd_spend = 0.0
        overall_wkdy_spend = 0.0
        true_date_counts = [0] * 7

        per_rest_tx: dict[str, list[tuple[bool, str, float, datetime.date]]] = defaultdict(list)
        per_rest_clues: dict[str, dict[str, int]] = defaultdict(
            lambda: {"delivery": 0, "online_pickup": 0, "travel": 0}
        )

        with zf.open(tx_sheet) as f:
            first = True
            for _, elem in ET.iterparse(f, events=("end",)):
                if elem.tag != f"{NS}row":
                    continue
                row: dict[int, str] = {}
                for c in elem:
                    ci = col_index(c.attrib["r"])
                    if ci > 7:
                        continue
                    t = c.attrib.get("t")
                    v = c.find(f"{NS}v")
                    if v is None:
                        continue
                    row[ci] = strings[int(v.text)] if t == "s" else (v.text or "")
                elem.clear()
                if first:
                    first = False
                    continue

                if row.get(6) != "Dining Out":
                    continue
                d_raw = row.get(1)
                amt_raw = row.get(5)
                if not d_raw or not amt_raw:
                    continue
                try:
                    dt = EXCEL_EPOCH + datetime.timedelta(days=int(round(float(d_raw))))
                    amt = -float(amt_raw)
                except ValueError:
                    continue
                if amt <= 0 or dt > datetime.date(2026, 12, 31):
                    continue

                acct = row.get(0, "")
                is_wknd, cluster = classify_tx_timing(acct, dt)
                if is_wknd:
                    overall_wknd += 1
                    overall_wknd_spend += amt
                else:
                    overall_wkdy += 1
                    overall_wkdy_spend += amt

                # True-date baseline: Chase, Amex, Fidelity Checking, or Fidelity Credit Card before 2016-07
                if acct != "Fidelity Credit Card" or dt < datetime.date(2016, 7, 1):
                    true_date_counts[dt.weekday()] += 1

                np = norm_text(row.get(4, ""))
                rp = norm_text(row.get(2, ""))
                for r, keys in matcher_entries:
                    rname = r["name"]
                    if rname == "BAE":
                        hit = np == "bae" or np.startswith("bae ") or " bae " in np
                    elif rname == "Vesta":
                        hit = "vesta" in np.split()
                    elif rname == "Ike's Love and Sandwiches":
                        hit = bool(re.search(r"\b(ike s|ikes)\b", np))
                    elif rname == "The Stand":
                        hit = np.startswith("the stand") or " the stand" in np
                    elif rname == "The Refuge":
                        hit = "the refuge" in np
                    else:
                        hit = any(k in np or k in rp for k in keys)
                    if hit:
                        per_rest_tx[r["id"]].append((is_wknd, cluster, amt, dt))
                        raw_upper = (row.get(2, "") or "").upper()
                        norm_upper = (row.get(4, "") or "").upper()
                        if re.search(r"(DOORDASH|DD \*|GRUBHUB|SEAMLESS|CAVIAR|POSTMATES|UBEREATS|UBER EATS)", raw_upper) or re.search(r"(DOORDASH|GRUBHUB|CAVIAR|POSTMATES)", norm_upper):
                            per_rest_clues[r["id"]]["delivery"] += 1
                        if re.search(r"(\bOLO\b|OLO\.COM|LEVELUP|HTTPS|WWW\.)", raw_upper):
                            per_rest_clues[r["id"]]["online_pickup"] += 1
                        # Travel detection excluding URL domains (.co, .com) & false state substrings
                        cleaned_for_travel = re.sub(r"\.[A-Z]{2,3}\b", "", raw_upper)
                        if (
                            re.search(r"\b(SFO|GATE \d+|RSW|BELLEVUE|RENTON|NEWCASTLE|MARCO ISLAND|FT\.? MYERS|NAPLES|INGLEWOOD|LAS VEGAS|RENO|SEATTLE|PORTLAND|DENVER|AUSTIN|CHICAGO)\b", cleaned_for_travel)
                            or re.search(r"\s+(FL|NV|HI|WA|TX)\s*$", cleaned_for_travel)
                        ):
                            per_rest_clues[r["id"]]["travel"] += 1
                        break

    style_buckets: dict[str, dict[str, int]] = defaultdict(lambda: {"weekend": 0, "weekday": 0})
    for r in favs:
        txs = per_rest_tx.get(r["id"], [])
        if not txs:
            continue
        wknd = sum(1 for is_w, _, _, _ in txs if is_w)
        wkdy = len(txs) - wknd
        fri_sat = sum(1 for _, cl, _, _ in txs if cl == "fri_sat")
        sun = sum(1 for _, cl, _, _ in txs if cl == "sun")
        tot = len(txs)
        wknd_pct = round(100.0 * wknd / tot, 1)
        wkdy_pct = round(100.0 - wknd_pct, 1)

        latest_dt = max(dt for _, _, _, dt in txs)
        earliest_dt = min(dt for _, _, _, dt in txs)
        latest_ym = latest_dt.strftime("%Y-%m")
        earliest_ym = earliest_dt.strftime("%Y-%m")

        r["lastVisitDate"] = latest_dt.isoformat()
        if not r["lastVisit"] or latest_ym > r["lastVisit"]:
            r["lastVisit"] = latest_ym
        if not r["firstVisit"] or earliest_ym < r["firstVisit"]:
            r["firstVisit"] = earliest_ym

        # Reconcile visit/spend totals when Normalized Payee variants capture additional visits
        if tot > (r["allTimeVisits"] or 0):
            tot_spend = round(sum(a for _, _, a, _ in txs), 2)
            cnt_2yr = sum(1 for _, _, _, dt in txs if dt >= datetime.date(2024, 12, 1))
            avg_sp = round(tot_spend / tot, 2)
            tier, _ = derive_price_tier(avg_sp, r["name"], r["diningStyle"])
            r["allTimeVisits"] = tot
            r["visitsLast2Yrs"] = max(r["visitsLast2Yrs"] or 0, cnt_2yr)
            r["totalSpend"] = tot_spend
            r["avgSpend"] = avg_sp
            r["priceTier"] = tier

        style_buckets[r["diningStyle"]]["weekend"] += wknd
        style_buckets[r["diningStyle"]]["weekday"] += wkdy

        if wknd_pct >= 75.0:
            day_pattern = "Weekend Staple"
            if sun >= fri_sat * 1.1 and sun >= 3:
                peak_hint = "Sunday Favorite"
            elif fri_sat >= sun * 1.3 and fri_sat >= 4:
                peak_hint = "Fri–Sat Favorite"
            else:
                peak_hint = "Weekend Favorite"
        elif wkdy_pct >= 40.0:
            day_pattern = "Weeknight Favorite"
            peak_hint = "Midweek Go-To"
        else:
            day_pattern = "Any Day"
            peak_hint = "All Week"

        r["dayPattern"] = day_pattern
        r["peakHint"] = peak_hint
        r["dowStats"] = {
            "matchedVisits": tot,
            "weekendVisits": wknd,
            "weekdayVisits": wkdy,
            "weekendPct": wknd_pct,
            "weekdayPct": wkdy_pct,
            "friSatLean": fri_sat,
            "sunLean": sun,
        }

    total_tx = overall_wknd + overall_wkdy
    by_style = []
    for style in ["Sit-Down", "Fast Casual", "Cafe / Bakery", "Dessert"]:
        b = style_buckets[style]
        t = b["weekend"] + b["weekday"]
        by_style.append(
            {
                "diningStyle": style,
                "weekendVisits": b["weekend"],
                "weekdayVisits": b["weekday"],
                "totalMatched": t,
                "weekendPct": round(100.0 * b["weekend"] / t, 1) if t else 0.0,
                "weekdayPct": round(100.0 * b["weekday"] / t, 1) if t else 0.0,
            }
        )

    true_total = sum(true_date_counts)
    return {
        "overall": {
            "totalTx": total_tx,
            "weekendTx": overall_wknd,
            "weekdayTx": overall_wkdy,
            "weekendPct": round(100.0 * overall_wknd / total_tx, 1) if total_tx else 0.0,
            "weekdayPct": round(100.0 * overall_wkdy / total_tx, 1) if total_tx else 0.0,
            "avgWeekendSpend": round(overall_wknd_spend / overall_wknd, 2) if overall_wknd else 0.0,
            "avgWeekdaySpend": round(overall_wkdy_spend / overall_wkdy, 2) if overall_wkdy else 0.0,
        },
        "trueDateBaseline": {
            "totalTx": true_total,
            "days": [
                {
                    "day": DAYS[i],
                    "count": true_date_counts[i],
                    "pct": round(100.0 * true_date_counts[i] / true_total, 1) if true_total else 0.0,
                }
                for i in range(7)
            ],
        },
        "byDiningStyle": by_style,
        "_clues": dict(per_rest_clues),
    }


def populate_habit_guesses(restaurants: list[dict[str, Any]], clues_by_id: dict[str, dict[str, int]]) -> None:
    """Assign data-informed first-pass serviceModes, meals, contexts, and guessReason."""
    for r in restaurants:
        name = r["name"]
        clues = clues_by_id.get(r["id"], {"delivery": 0, "online_pickup": 0, "travel": 0})
        curated = CURATED_HABIT_GUESSES.get(name)

        is_reviewed = bool(curated and curated.get("reviewed"))

        if curated:
            service = list(curated["serviceModes"])
            meals = list(curated["meals"])
            contexts = list(curated["contexts"])
            reason_parts = [curated["note"]]
        else:
            style = r["diningStyle"]
            cuisine_low = (r["cuisine"] or "").lower()
            if style == "Dessert":
                service, meals = ["Takeout"], ["Snack"]
            elif style == "Cafe / Bakery":
                service = ["Takeout"]
                meals = ["Breakfast", "Snack"] if "coffee" in cuisine_low else ["Breakfast", "Lunch"]
            elif style == "Fast Casual":
                service, meals = ["Takeout"], ["Lunch", "Dinner"]
            else:
                service = ["Dine-In"]
                meals = ["Breakfast", "Lunch"] if any(k in cuisine_low for k in ["breakfast", "brunch", "diner"]) else ["Dinner"]
            contexts = ["Home"]
            reason_parts = [f"{style} ({r['cuisine']})"]

        # Enrich dynamically from Expenses clues only for unreviewed guesses
        if not is_reviewed:
            if clues.get("delivery", 0) > 0 and "Delivery" not in service:
                service.append("Delivery")
            if clues.get("online_pickup", 0) > 0 and "Takeout" not in service:
                service.append("Takeout")
            if clues.get("travel", 0) > 0 and "While Traveling" not in contexts:
                contexts.append("While Traveling")

        clue_bits = []
        if clues.get("delivery", 0) > 0:
            clue_bits.append(f"{clues['delivery']} delivery orders")
        if clues.get("online_pickup", 0) > 0:
            clue_bits.append(f"{clues['online_pickup']} online/app orders")
        if clues.get("travel", 0) > 0:
            clue_bits.append(f"{clues['travel']} airport/travel charges")

        if clue_bits:
            reason_parts.append("Expenses: " + ", ".join(clue_bits))

        r["serviceModes"] = service
        r["meals"] = meals
        r["contexts"] = contexts
        r["guessReason"] = " · ".join(reason_parts)
        r["attributesReviewed"] = is_reviewed
        r["permanentlyClosed"] = bool(curated and curated.get("closed"))
        # Strip cumulative lifetime spend while preserving avgSpend per visit
        r["totalSpend"] = None


def pick_cuisine_cover(r: dict[str, Any]) -> str:
    """Choose the best warm editorial cuisine fallback cover banner."""
    c = (r.get("cuisine") or "").lower()
    style = r.get("diningStyle") or ""
    if "seafood" in c:
        return "assets/cuisines/seafood.jpg"
    if "pizza" in c:
        return "assets/cuisines/pizza.jpg"
    if "italian" in c or "french" in c:
        return "assets/cuisines/italian.jpg"
    if style == "Dessert" or any(k in c for k in ["ice cream", "frozen yogurt", "dessert"]):
        return "assets/cuisines/dessert.jpg"
    if style == "Cafe / Bakery" or any(k in c for k in ["coffee", "bagel", "bakery"]):
        return "assets/cuisines/coffee_bakery.jpg"
    if any(k in c for k in ["thai", "ramen", "japanese", "poke", "chinese", "asian"]):
        return "assets/cuisines/asian_noodles.jpg"
    if any(k in c for k in ["mexican", "indian", "pakistani", "tapas", "latin"]):
        return "assets/cuisines/mexican_indian.jpg"
    if any(k in c for k in ["mediterranean", "persian", "salad", "healthy"]):
        return "assets/cuisines/mediterranean_healthy.jpg"
    return "assets/cuisines/burgers_pub.jpg"


def attach_assets(restaurants: list[dict[str, Any]], manifest_path: Path) -> None:
    manifest: dict[str, Any] = {}
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    for r in restaurants:
        m = manifest.get(r["id"], {})
        real_photo = m.get("photo")
        r["website"] = m.get("website") or ""
        r["logo"] = m.get("logo") or None
        if real_photo:
            r["photo"] = real_photo
            r["photoIsReal"] = True
        else:
            r["photo"] = pick_cuisine_cover(r)
            r["photoIsReal"] = False


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate data.js from tracker and expenses xlsx files.")
    parser.add_argument("--restaurants", required=True, help="Path to Favorite Restaurants Tracker .xlsx")
    parser.add_argument("--expenses", required=False, help="Path to Expenses .xlsx for day-of-week patterns")
    parser.add_argument("--out", default="data.js", help="Output JS file path")
    args = parser.parse_args()

    restaurants, meta = parse_restaurants(Path(args.restaurants))
    dow_insights = None
    clues_by_id: dict[str, dict[str, int]] = {}
    if args.expenses:
        dow_insights = analyze_expenses(Path(args.expenses), restaurants)
        clues_by_id = dow_insights.pop("_clues", {})

    populate_habit_guesses(restaurants, clues_by_id)
    out_path = Path(args.out)
    manifest_path = out_path.parent / "assets" / "manifest.json"
    attach_assets(restaurants, manifest_path)

    payload = {
        "meta": meta,
        "restaurants": restaurants,
        "dayOfWeekInsights": dow_insights,
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    js_body = "// Auto-generated by scripts/sync_xlsx.py — do not edit manually.\n"
    js_body += "window.RESTAURANT_DATA = " + json.dumps(payload, indent=2, ensure_ascii=False) + ";\n"
    out_path.write_text(js_body, encoding="utf-8")

    favs = [r for r in restaurants if r["list"] == "favorite"]
    wtts = [r for r in restaurants if r["list"] == "want_to_try"]
    matched = sum(1 for r in favs if r["dowStats"] is not None)
    print(
        f"Wrote {out_path} ({len(favs)} favorites, {len(wtts)} want-to-try, "
        f"{matched}/{len(favs)} matched in Expenses)."
    )


if __name__ == "__main__":
    main()
