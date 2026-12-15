"""End-to-end checks for a blocked figure eight and its pen-up bypass."""

import numpy as np

from trace_arm import HOME, references, simulate

T = np.linspace(0, 2*np.pi, 181)
EIGHT = list(zip(.455 + .17*np.sin(T), -.075 + .125*np.sin(2*T)))
BLOCK = (.50, -.17)


def test_obstructed_start_never_teleports_to_free_pose():
    result = simulate(EIGHT, (0., 0.))
    assert result["error"] and not result["frames"]


def test_detour_pauses_ink_and_clears_both_links():
    result = simulate(EIGHT, BLOCK)
    assert not result["error"], result["error"]
    assert result["detours"] >= 1
    assert any(np.any(np.max(np.abs(np.asarray(line) - BLOCK), axis=1) <= .05)
               for line in result["skipped"])

    frames = np.asarray(result["frames"])
    ink = np.flatnonzero(frames[:, 5])
    assert len(ink) > 1
    travel = frames[ink[0]:ink[-1], :]
    lifted = travel[travel[:, 5] == 0, 3:5]
    assert len(lifted) > 1 and np.ptp(lifted, axis=0).max() > .01

    # Independently sample each measured link every 2 mm or less and
    # compute the Euclidean distance from its centerline to the square.
    elbow = .4 * np.column_stack((np.cos(frames[:, 1]), np.sin(frames[:, 1])))
    fraction = np.linspace(0, 1, 201)[:, None]
    for start, end in [(np.zeros_like(elbow), elbow), (elbow, frames[:, 3:5])]:
        samples = start[:, None] + (end-start)[:, None] * fraction
        delta = np.maximum(np.abs(samples - BLOCK) - .05, 0)
        assert np.min(np.sum(delta**2, axis=2)) >= .025**2


def test_detour_is_repeatable_and_speed_limited():
    first = simulate(EIGHT, BLOCK)
    assert not first["error"], first["error"]
    second = simulate(EIGHT, BLOCK)
    for key in ("frames", "skipped", "detours", "alternate"):
        assert first[key] == second[key]
    poses = [q for q, _ in references(EIGHT, BLOCK)]
    assert np.max(np.abs(np.diff([HOME, *poses], axis=0))) <= .002 + 1e-10


def test_search_routes_around_a_blocked_straight_transfer():
    from routing import transfer
    from trace_arm import check, Blocked

    # Extract the actual exit and reentry references around the first gap.
    route = list(references(EIGHT, BLOCK))
    gaps = np.diff([int(ink) for _, ink in route])
    start = route[np.flatnonzero(gaps == -1)[0]][0]
    end = route[np.flatnonzero(gaps == 1)[1]][0]

    def clear(q):
        try:
            check(q, BLOCK, .012)
            return True
        except Blocked:
            return False

    assert not all(map(clear, np.linspace(start, end, 101)))
    path = transfer(start, end, clear)
    assert len(path) > 1 and path[-1] == end


def test_fully_covered_stroke_cannot_claim_success():
    result = simulate([(.48, -.16), (.52, -.18)], BLOCK)
    assert result["error"] and not result["frames"]


def test_shoulder_seam_at_full_extension():
    result = simulate([(-.72, 0)], BLOCK)
    assert "unreachable" in result["error"] and not result["frames"]


def test_flange_blocks_even_when_the_hinge_axis_is_clear():
    result = simulate(EIGHT, (-.11, 0))
    assert "Base blocked" in result["error"] and not result["frames"]


def test_taper_distinguishes_wide_motor_end_and_narrow_pen_end():
    from trace_arm import intersects
    assert intersects((0, 0), (.32, 0), (.02, .082), .086, .075)
    assert not intersects((0, 0), (.32, 0), (.30, .082), .086, .075)
