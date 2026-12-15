import mujoco
import numpy as np
import pytest

from trace_arm import MODEL, contact_load, nib_drag, simulate


@pytest.mark.parametrize("block, lifts", [((.125, -.172), 0), ((.5, -.17), 2)])
def test_force_controls_ink_without_chatter(block, lifts):
    t = np.linspace(0, 2*np.pi, 181)
    points = list(zip(.455 + .17*np.sin(t), -.075 + .125*np.sin(2*t)))
    result = simulate(points, block)
    assert not result["error"]
    gap, load, shoulder, elbow = np.asarray(result["physics"]).T
    ink = np.asarray(result["frames"])[:, 5].astype(bool)
    np.testing.assert_array_equal(ink, load > .01)
    assert np.count_nonzero(np.diff(ink)) == 2*lifts + 1
    assert gap[0] == pytest.approx(.012) and np.max(gap[ink]) <= 0
    assert .8 < np.median(load[ink]) < 1 and load.max() < 2
    assert max(abs(shoulder).max(), abs(elbow).max()) <= 6
    for run in np.split(gap, np.flatnonzero(np.diff(ink)) + 1)[::2]:
        assert run.max() > .011


def test_sliding_drag_dissipates_energy_only_under_load():
    data = mujoco.MjData(MODEL)
    data.qvel[:2] = [.5, -.2]
    mujoco.mj_forward(MODEL, data)
    jac = np.empty((3, MODEL.nv))
    nib_drag(data, 1., jac)
    assert data.qfrc_applied @ data.qvel < 0
    nib_drag(data, 0., jac)
    assert not data.qfrc_applied.any()


def test_obstacle_contact_veto_independent_of_planner():
    data = mujoco.MjData(MODEL)
    data.mocap_pos[0, :2] = [.2, 0]
    mujoco.mj_forward(MODEL, data)
    with pytest.raises(ValueError, match="Obstacle contact"):
        contact_load(data, np.zeros(6))
