"""How many texts that were changed together does a ranking find, each from one of the others?"""
import json, sys
import numpy as np
d = json.load(open(sys.argv[1])); T = d["texts"]; at = {t: i for i, t in enumerate(T)}
name = sys.argv[2]
if name == "letters":
    from collections import Counter
    grams = [Counter(t[i:i+4] for i in range(max(1, len(t)-3))) for t in T]
    voc = {}; [voc.setdefault(g, len(voc)) for c in grams for g in c]
    df = np.zeros(len(voc)); [df.__setitem__(voc[g], df[voc[g]]+1) for c in grams for g in c]
    idf = np.log(len(T)/df); post = [[] for _ in voc]
    w = [{voc[g]: n*idf[voc[g]] for g, n in c.items()} for c in grams]
    nr = np.array([sum(x*x for x in v.values())**.5 or 1 for v in w])
    for i, v in enumerate(w): [post[g].append((i, x/nr[i])) for g, x in v.items()]
    def sims(i):
        s = np.zeros(len(T))
        for g, x in w[i].items():
            for j, y in post[g]: s[j] += x/nr[i]*y
        return s
else:
    V = np.fromfile(sys.argv[3], dtype="float32").reshape(len(T), -1)
    def sims(i): return V @ V[i]
paths = {}
for k, t in d["cur"].items(): paths.setdefault(t[:600], k)
tot = found5 = found10 = found20 = word = new = 0; prec = {}; samples = []
for c in d["commits"]:
    for k, t in c["old"].items():
        i = at[t[:600]]; s = sims(i); s[i] = -9
        order = np.argsort(-s)
        rank = np.empty(len(T), int); rank[order] = np.arange(len(T))
        for k2, t2 in c["old"].items():
            if t2[:600] == t[:600]: continue
            r = rank[at[t2[:600]]]; w_ = k2 in c["word"][k]
            tot += 1; word += w_; found5 += r < 5; found10 += r < 10; found20 += r < 20
            hit = r < 10 and not w_; new += hit
            sib = {x[:600] for x in c["old"].values()}
            for th in (.6, .7, .8, .85, .9, .95):
                if k2 == list(c["old"])[-1] or (k == list(c["old"])[-1] and k2 == list(c["old"])[-2]):
                    n = (s > th).sum(); h = sum(s[at[x]] > th for x in sib if x != t[:600])
                    a = prec.setdefault(th, [0, 0, 0]); a[0] += n; a[1] += h; a[2] += 1
            if hit and len(samples) < 400: samples.append((c["c"], round(float(s[at[t2[:600]]]), 2), int(r), t[:70], t2[:70]))
print(f"## {name}: pairs {tot}; word check finds {word}; top5 {found5}, top10 {found10}, top20 {found20}; new over word check in top10: {new}")
for th, (n, h, q) in prec.items(): print(f"   over {th}: lists {n/max(q,1):.1f} texts per change, {h} right")
import random; random.seed(1)
for x in random.sample(samples, min(14, len(samples))): print("  ", x)
for q in ("משלמים ישירות לבית העסק, לא באתר.", "הבדיקה מסתיימת בדרך כלל תוך 3 ימי עסקים", "החנות שלכם בחינם", "לא צריך רישיון כדי להצטרף", "עוזרי AI"):
    near = min((t for t in T if q[:12] in t), key=len, default=None)
    if near:
        s = sims(at[near]); print("\n? " + near[:100])
        for j in np.argsort(-s)[1:13]: print(f"   {s[j]:.2f} {T[j][:95]}")
