"""Collect test documents: the official unit tests and examples, and damaged copies of the examples.
python3 tests/corpus.py CEN_REPO PEPPOL_REPO OUT_FOLDER"""
import copy, glob, os, random, sys
from lxml import etree

cen, peppol, out = sys.argv[1:4]
os.makedirs(out, exist_ok=True)
safe = etree.XMLParser(resolve_entities=False, no_network=True, remove_comments=True)
n = 0
def save(name, el):
    global n
    n += 1
    etree.ElementTree(el).write(os.path.join(out, name + ".xml"), encoding="UTF-8", xml_declaration=True)
for tag, pattern in (("cen-inv", cen + "/test/Invoice-unit-UBL/*.xml"), ("cen-cn", cen + "/test/CreditNote-unit-UBL/*.xml"), ("pep", peppol + "/rules/unit-UBL-PEPPOL/*.xm*"), ("sk", peppol + "/rules/unit-UBL-SK/*.xml")):
    for f in sorted(glob.glob(pattern)):
        k = 0
        for t in etree.parse(f, safe).getroot().iter("{*}test"):
            for d in t:
                if etree.QName(d).localname in ("Invoice", "CreditNote"):
                    k += 1
                    d = copy.deepcopy(d); d.tail = None
                    save(f"{tag}-{os.path.splitext(os.path.basename(f))[0]}-{k}", d)
examples = []
for f in sorted(glob.glob(cen + "/ubl/examples/*") + glob.glob(peppol + "/rules/examples/*.xml")):
    try: root = etree.parse(f, safe).getroot()
    except etree.XMLSyntaxError as e: print("skipped", f, e); continue
    if etree.QName(root).localname not in ("Invoice", "CreditNote"): continue
    name = "ex-" + "".join(c if c.isalnum() else "_" for c in os.path.splitext(os.path.basename(f))[0])
    save(name, root); examples.append((name, root))
rnd = random.Random(16931)
NUM = lambda e: any(etree.QName(e).localname.endswith(s) for s in ("Amount", "Quantity", "Percent", "Numeric"))
for name, root in examples:
    if len(etree.tostring(root)) > 60000: continue
    for i in range(60):
        r = copy.deepcopy(root); els = [e for e in r.iter() if isinstance(e.tag, str) and e is not r]
        for _ in range(rnd.choice((1, 1, 1, 2, 3))):
            e = rnd.choice(els); how = rnd.randrange(7); p = e.getparent()
            if p is None: continue
            if how <= 1: p.remove(e)
            elif how == 2: p.insert(p.index(e), copy.deepcopy(e))
            elif how == 3 and e.attrib: k = rnd.choice(list(e.attrib)); e.attrib.pop(k) if rnd.random() < .5 else e.set(k, rnd.choice(("XX", "0088", "9930", "USD", "0192", "")))
            elif how == 4 and len(e) == 0 and NUM(e): e.text = rnd.choice(("0", "-1", "12.345", "1000", "0.005", str(rnd.randrange(1, 9999) / 100)))
            elif how == 5 and etree.QName(e).localname == "ID" and etree.QName(p).localname in ("TaxCategory", "ClassifiedTaxCategory"): e.text = rnd.choice(("S", "Z", "E", "AE", "K", "G", "O", "L", "M", "B", "X"))
            elif len(e) == 0: e.text = rnd.choice(("", " ", "380", "381", "384", "true", "false", "2025-02-30", "2024-01-01", "EUR", "DE", "SK", "VAT", "30", "abc"))
        save(f"mut-{name}-{i:02}", r)
print(n, "documents")
