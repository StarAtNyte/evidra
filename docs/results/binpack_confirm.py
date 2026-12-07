import sys, math, importlib.util, numpy as np
sys.path.insert(0, ".")
from evaluate import instance, pack, CAPACITY
def load(path):
    spec = importlib.util.spec_from_file_location("h"+str(abs(hash(path))), path); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m.priority
paths = sys.argv[1:]; fs = [load(p) for p in paths]
for label, seeds, n in [("300 x n=1000", range(70000, 70300), 1000), ("40 x n=5000", range(80000, 80040), 5000), ("12 x n=10000", range(90000, 90012), 10000)]:
    res = {p: [] for p in paths}
    for seed in seeds:
        items = instance(seed, n); bound = math.ceil(items.sum()/CAPACITY)
        for p, f in zip(paths, fs): res[p].append(100*(pack(items, f)-bound)/bound)
    base = np.array(res[paths[0]])
    print(label)
    for p in paths:
        a = np.array(res[p]); d = base - a
        print(f"  {p.split('/')[-2] if '/' in p else p:10s} excess {a.mean():.4f}%  better than first by {d.mean():+.4f} ± {1.96*d.std(ddof=1)/math.sqrt(len(d)):.4f}  wins {int((d>0).sum())}/{len(d)}")
