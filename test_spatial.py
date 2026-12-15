"""Spatial arm acceptance tests. Inspect every physics step, including lifts."""
import mujoco
import numpy as np
import pytest

import spatial


T = np.linspace(0, 2*np.pi, 181)
EIGHT = list(zip(.455 + .17*np.sin(T), -.075 + .125*np.sin(2*T)))
CLEAR = [[-.24, -.20], [.12, .40]]
DETOUR = [[.55, -.19], [.12, .40]]


@pytest.mark.parametrize("xyz", [(.4, .035, .55), (.455, -.075, .13),
                                  (.35, .3, .515), (-.26, .33, .13)])
def test_spatial_ik_matches_mujoco_geometry(xyz):
    q = spatial.ik(*xyz)
    np.testing.assert_allclose(spatial.fk(q), xyz, atol=1e-10)
    data = mujoco.MjData(spatial.MODEL)
    data.qpos[:] = [*q, -q[1]-q[2], .012]
    mujoco.mj_forward(spatial.MODEL, data)
    np.testing.assert_allclose(data.body("wrist").xpos, xyz, atol=1e-10)
    np.testing.assert_allclose(data.site("tip").xpos, np.subtract(xyz, [0, 0, .13]),
                               atol=1e-10)


@pytest.mark.parametrize("sign", [-1, 1])
def test_motor_limits_clamp_excess_commands(sign):
    model = spatial.MODEL
    data = mujoco.MjData(model)
    data.ctrl[:] = sign * 1000
    mujoco.mj_forward(model, data)
    np.testing.assert_allclose(data.actuator_force, np.multiply(sign, [16, 24, 12, 4]))


@pytest.mark.parametrize("blocks, transfers", [(CLEAR, 0), (DETOUR, 2)])
def test_spatial_replay(monkeypatch, blocks, transfers):
    forward = mujoco.mj_forward
    model = spatial.MODEL
    pairs = [(tower, i) for tower in spatial.TOWERS for i in range(model.ngeom)
             if i not in spatial.TOWERS and i != spatial.PAPER]
    gaps = []
    tilt = []

    def inspect(m, d):
        forward(m, d)
        # Check all 500 Hz steps, including the first one before frame export.
        assert np.all(np.abs(d.actuator_force) < m.actuator_forcerange[:, 1])
        # Use actual collision shapes and orientations rather than the planner's
        # proxy segments. Catch a strike between two exported playback samples.
        gaps.append(min(mujoco.mj_geomDistance(m, d, a, b, .2, None) for a, b in pairs))
        tilt.append(np.linalg.norm(d.body("wrist").xmat.reshape(3, 3)[:2, 2]))

    monkeypatch.setattr(mujoco, "mj_forward", inspect)
    result = spatial.simulate(EIGHT, blocks)
    assert not result["error"], result["error"]
    assert result["detours"] == len(result["skipped"]) == transfers
    frames = np.asarray(result["frames"])
    physics = np.asarray(result["physics"])
    assert len(gaps) >= round(frames[-1, 0]/model.opt.timestep)
    assert min(gaps) > .002
    assert max(tilt) < .001
    assert np.all(np.abs(physics[:, 2:]) <= [16, 24, 12, 4])

    ink = frames[:, 5].astype(bool)
    load = physics[:, 1]
    np.testing.assert_array_equal(ink, load > .01)
    assert not ink[0] and not ink[-1]
    switches = np.flatnonzero(np.diff(ink)) + 1
    assert len(switches) == 2*(transfers+1)
    assert .6 < np.median(load[ink]) < 1.5 and max(load) < 3
    assert np.max(np.abs(frames[ink, 7])) < .001
    for segment in np.split(frames, switches)[::2]:
        assert max(segment[:, 7]) > .27 + .08
    np.testing.assert_allclose(frames[ink][[0, -1], 3:5], [EIGHT[0], EIGHT[-1]], atol=.002)


@pytest.mark.parametrize("points,blocks", [
    ([(.9, .1), (1.1, .2)], CLEAR),
    ([(.05, .0), (-.05, .05)], CLEAR),
    ([(.4, -.01), (.4, .01)], [[.4, 0], [.12, .4]]),
    (EIGHT, [[0, 0], [.12, .4]]),
    (EIGHT, [[.45, .2], [.47, .2]]),
    ([(.4, .1), (np.nan, .2)], CLEAR),
])
def test_rejection_with_no_partial_playback(points, blocks):
    result = spatial.simulate(points, blocks)
    assert result["error"] and not result["frames"] and not result["physics"]


def test_reachable_inner_stroke_uses_a_wider_overhead_approach():
    # Lifting vertically at 25 cm would put the shoulder beyond its stop.
    points = [(.25, 0), (.55, 0)]
    result = spatial.simulate(points, CLEAR)
    assert not result["error"], result["error"]
    ink = np.asarray([f for f in result["frames"] if f[5]])
    np.testing.assert_allclose(ink[[0, -1], 3:5], points, atol=.002)
    assert not result["skipped"]


def test_filtered_commands_are_checked_before_simulation(monkeypatch):
    # Inject one colliding pose into the filter output between normal samples.
    original = np.convolve
    collision = iter((*spatial.ik(*DETOUR[0]), 0.))

    def corrupted_filter(*args, **kwargs):
        samples = original(*args, **kwargs)
        samples[37] = next(collision)
        return samples

    monkeypatch.setattr(np, "convolve", corrupted_filter)
    with pytest.raises(ValueError, match="Transfer blocked"):
        spatial.plan(EIGHT, DETOUR)


@pytest.mark.parametrize("points, runs", [
    ([(.35, .1), (.9, .2)], 1),     # leaves the outer reach
    ([(.35, .1), (-.35, -.1)], 2),  # passes over the base
])
def test_out_of_reach_parts_are_skipped_not_rejected(points, runs):
    result = spatial.simulate(points, [[-.5, .5], [.12, .4]])
    assert not result["error"], result["error"]
    assert result["outOfReach"] and result["skipped"]
    assert result["detours"] == runs - 1
    ink = np.asarray([f for f in result["frames"] if f[5]])
    assert np.hypot(ink[:, 3], ink[:, 4]).max() < .76 and np.hypot(ink[:, 3], ink[:, 4]).min() > .17
    np.testing.assert_allclose(ink[0, 3:5], points[0], atol=.002)


def test_strokes_chain_from_the_previous_measured_pose():
    first = spatial.simulate(EIGHT, CLEAR)
    assert not first["error"]
    # Next stroke starts where the arm actually stopped, at rest, without a jump.
    second = spatial.simulate([[.30, .25], [.45, .30], [.55, .15]], CLEAR, first["end"])
    assert not second["error"], second["error"]
    np.testing.assert_allclose(second["frames"][0][1:3], first["frames"][-1][1:3], atol=1e-9)
    assert np.allclose(second["frames"][0][6], first["frames"][-1][6], atol=1e-9)
    last = np.asarray(first["frames"][-10:])
    assert np.ptp(last[:, 1:3], axis=0).max() < 2e-3  # settled before handing over


def test_start_pose_must_be_valid_and_clear():
    assert "Invalid" in spatial.simulate(EIGHT, CLEAR, [0, 9, 0])["error"]
    # A low start pose with a tower right under the pen.
    low = spatial.ik(.3, -.2)
    assert "Starting pose blocked" in spatial.simulate(EIGHT, [[.3, -.2], [.12, .4]], low)["error"]
