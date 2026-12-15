import numpy as np
import pytest

from trace_arm import fk, ik, references, simulate

HOME = (.6, -1.2)
CLEAR = (-.3, -.3)
STROKE = [(.48, -.08), (.52, .08), (.44, .1)]


@pytest.mark.parametrize("elbow", [-2.79, -1.1, .5, 2.79])
def test_inverse_preserves_nearby_branch_across_angle_wrap(elbow):
    for shoulder in np.linspace(-3.1, 3.1, 17):
        angle = shoulder + elbow
        xy = (.4 * np.cos(shoulder) + .32 * np.cos(angle),
              .4 * np.sin(shoulder) + .32 * np.sin(angle))
        q = ik(xy, (shoulder + .01, elbow))
        np.testing.assert_allclose(q, [shoulder, elbow], atol=1e-9)
        np.testing.assert_allclose(fk(q), xy, atol=1e-9)


@pytest.mark.parametrize("xy", [(.721, 0), (0, 0), (.1, 0)])
def test_outside_reach_or_elbow_limits(xy):
    with pytest.raises(ValueError):
        ik(xy, HOME)


@pytest.mark.parametrize("end", [(.8, .1), (-.48, .08)])
def test_rejects_unreachable_endpoint_or_segment_interior(end):
    result = simulate([STROKE[0], end], CLEAR)
    assert result["error"] and not result["frames"]


def test_elbow_blocked_even_with_clear_pen():
    # The home elbow is at (0.330, 0.226), well away from the stroke.
    result = simulate(STROKE, (.33, .226))
    assert result["error"] and not result["frames"]


def test_speed_limit_includes_approach_and_corners():
    targets, ink = zip(*references(STROKE, CLEAR))
    steps = np.diff([HOME, *targets], axis=0)
    assert np.max(np.abs(steps)) <= .002 + 1e-10
    assert not ink[0] and any(ink)
    np.testing.assert_allclose(fk(targets[-1]), STROKE[-1], atol=1e-6)


def test_measured_tip_follows_joints_and_settles():
    result = simulate(STROKE, CLEAR)
    assert not result["error"], result["error"]
    frames = np.asarray(result["frames"])
    assert np.all(np.diff(frames[:, 0]) > 0)
    assert np.count_nonzero(frames[:, 5]) > 2
    expected = [fk(q) for q in frames[:, 1:3]]
    np.testing.assert_allclose(frames[:, 3:5], expected, atol=2e-6)
    np.testing.assert_allclose(frames[-1, 3:5], STROKE[-1], atol=.001)


def test_block_between_vertices_skips_ink():
    result = simulate([(.4, -.2), (.4, .2)], (.4, 0))
    assert not result["error"] and result["detours"] == 1
    assert len(result["skipped"]) == 1
    np.testing.assert_allclose(result["frames"][-1][3:5], (.4, .2), atol=.001)


def test_measured_motion_is_not_reference_playback():
    frames = simulate(STROKE, CLEAR)["frames"]
    route = list(references(STROKE, CLEAR))
    assert any(np.linalg.norm(np.subtract(frame[1:3], route[round(frame[0]/.002)-1][0])) > .01
               for frame in frames if frame[5])


def test_demo_and_alternative_elbow_route():
    t = np.linspace(0, 2*np.pi, 181)
    points = list(zip(.455 + .17*np.sin(t), -.075 + .125*np.sin(2*t)))
    demo = simulate(points, (.125, -.172))
    assert not demo["error"] and demo["frames"][-1][0] == pytest.approx(6.09)
    alternate = simulate(points, (.23, .39))
    assert not alternate["error"] and alternate["alternate"]
    assert not alternate["skipped"]
    assert all(frame[2] > 0 for frame in alternate["frames"] if frame[5])
    np.testing.assert_allclose(alternate["frames"][-1][3:5], points[-1], atol=.001)
