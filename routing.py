"""Bounded, deterministic A* in shoulder/elbow space for pen-up transfers."""
from heapq import heappop, heappush
from math import ceil, dist


def transfer(start, goal, clear):
    def visible(a, b):
        # The link motion from the nearest sample is at most 5.2 mm.
        n = max(1, ceil(max(abs(a[0]-b[0]), abs(a[1]-b[1]))/.01))
        return all(clear((a[0]+(b[0]-a[0])*i/n, a[1]+(b[1]-a[1])*i/n))
                   for i in range(n+1))

    if visible(start, goal):
        return [goal]
    step = .06
    source = (0, 0)
    costs = {source: 0.}
    parent = {source: None}
    queue = [(dist(start, goal), 0., source)]

    def pose(node):
        return start[0]+step*node[0], start[1]+step*node[1]

    while queue and len(costs) < 4500:
        _, cost, node = heappop(queue)
        if cost > costs[node]:
            continue
        here = pose(node)
        if dist(here, goal) < .18 and visible(here, goal):
            path = [goal]
            while node is not None:
                path.append(pose(node))
                node = parent[node]
            # Remove grid zigzags only when the whole shortcut is clear.
            result = []
            while len(path) > 1:
                origin = path.pop()
                i = next(i for i, p in enumerate(path) if visible(origin, p))
                result.append(path[i])
                path = path[:i+1]
            return result
        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1),(1,1),(-1,1),(1,-1),(-1,-1)):
            nxt = node[0]+dx, node[1]+dy
            q = pose(nxt)
            if abs(q[0]) > 3.14 or abs(q[1]) > 2.8:
                continue
            new = cost + dist(here, q)
            if new >= costs.get(nxt, float('inf')) or not visible(here, q):
                continue
            costs[nxt] = new
            parent[nxt] = node
            heappush(queue, (new+dist(q, goal), new, nxt))
    raise ValueError("No safe transfer found")
