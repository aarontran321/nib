from pathlib import Path

import mujoco
import numpy as np


def test_motor_response():
    model = mujoco.MjModel.from_xml_path(str(Path(__file__).with_name("arm.xml")))
    data = mujoco.MjData(model)
    data.ctrl[:2] = [0.6, -1.2]
    mujoco.mj_step(model, data)
    assert np.max(np.abs(data.qpos)) < 0.01
    assert np.max(np.abs(data.actuator_force)) <= 6
    mujoco.mj_step(model, data, nstep=1000)
    mujoco.mj_forward(model, data)
    expected = [.72 * np.cos(.6), .08 * np.sin(.6), .012]
    np.testing.assert_allclose(data.site("tip").xpos, expected, atol=.001)
