# Online bin packing (Weibull)

Items arrive one by one and must be placed immediately into a bin of capacity 100.
`heuristic.py` defines `priority(item, bins)`: given the item size and a numpy array of
the remaining capacities of the open bins that can hold it, return one score per bin.
The item goes into the highest-scoring bin; if none fits, a new bin opens.

Item sizes follow a Weibull distribution (shape 3, scale 45), rounded to integers in [1, 100].
The score is the mean percentage of bins used beyond the L1 lower bound ceil(sum(items)/100),
over many instances of several sizes (n=1000 and n=5000 items). Lower is better; a heuristic
must work across scale. Best fit (the baseline) is a strong classical heuristic;
FunSearch (Nature, 2023) reported evolved priority functions that beat it clearly on this distribution.

The function must be deterministic, fast (it is called once per item), and return a finite
array with the same length as `bins`.
