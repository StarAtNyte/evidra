"""Online bin packing priority function (the program Evidra evolves).

Items arrive one at a time and must be placed immediately. For each item the
evaluator calls priority(item, bins) with the remaining capacities of every
open bin that can hold the item, and places the item in the bin with the
highest priority. If no open bin fits, a new bin is opened.

Baseline: best fit (prefer the bin that leaves the least space).
"""
import numpy as np


def priority(item: float, bins: np.ndarray) -> np.ndarray:
    """Return one priority score per candidate bin (higher is chosen)."""
    return -(bins - item)
