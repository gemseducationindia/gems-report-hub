"""Encrypt the marketing budgets for the Budget vs spend page. This repo is public, so only the encrypted file is committed.

    pip install cryptography
    python budget/seal.py budget.json         # budget.json = your own copy, kept OUTSIDE this repo
    git commit -am "Update budgets" && git push

Writes budget/budget.enc.json, which only Admin and Corporate Reports Hub logins can open (gems-team-productivity logins.json:
"admin" or campuses "all"). Run it again when a budget changes, or when an Admin or Corporate login is added, reset or removed.

budget.json: {"since": "2026-09-01", "foot": "text under the table", "schools": [{"campus", "city", "school", "google", "meta"}]},
rupees, net of GST; spend is counted from "since".
Format: {"w": {login id: RSA-OAEP-SHA256(key)}, "iv", "ct": AES-256-GCM(JSON)}.
"""
import base64, json, os, secrets, sys, urllib.request
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

LOGINS = "https://raw.githubusercontent.com/gemseducationindia/gems-team-productivity/main/logins.json"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "budget.enc.json")
b64 = lambda b: base64.b64encode(b).decode()


def seal(budget, logins):
    for s in budget["schools"]:
        for k in ("google", "meta"):
            if type(s[k]) not in (int, float) or s[k] < 0: sys.exit(f"{s['campus']}: {k} must be a number")
    readers = {u: e for u, e in logins.items() if e.get("admin") or e.get("campuses") == "all"}
    if not any(e.get("admin") for e in readers.values()): sys.exit("no admin login found, nothing written")
    k, iv = secrets.token_bytes(32), secrets.token_bytes(12)
    oaep = padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None)
    w = {u: b64(serialization.load_der_public_key(base64.b64decode(e["pub"])).encrypt(k, oaep)) for u, e in sorted(readers.items())}
    return {"w": w, "iv": b64(iv), "ct": b64(AESGCM(k).encrypt(iv, json.dumps(budget, ensure_ascii=False).encode(), None))}


if __name__ == "__main__":
    if len(sys.argv) < 2: sys.exit(__doc__)
    logins = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else json.load(urllib.request.urlopen(LOGINS, timeout=30))
    sealed = seal(json.load(open(sys.argv[1], encoding="utf-8")), logins)
    with open(OUT, "w") as f: json.dump(sealed, f, indent=1); f.write("\n")
    print(f"sealed for {len(sealed['w'])} Admin/Corporate logins")
