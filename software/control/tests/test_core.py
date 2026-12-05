import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest

from sipax.alignment import ActiveAligner
from sipax.errors import RecipeError
from sipax.machine import M2Machine, State
from sipax.pid import PID
from sipax.plant_sim import SimStage
from sipax.presets import SIM_SMF
from sipax.recipe import validate


@pytest.mark.parametrize("seed", range(10))
def test_alignment_meets_kpi(seed):
    st = SimStage(seed=seed)
    r = ActiveAligner(st, SIM_SMF).run()
    assert math.hypot(r.x - st.peak[0], r.y - st.peak[1]) < 1.0


def test_no_signal_goes_to_error():
    m = M2Machine(SimStage(seed=0, p_max_dbm=-60), SIM_SMF)
    m.home(); m.align()
    assert m.state == State.ERROR and m.last_error.code == "E500"


def test_sensor_fault_goes_to_error():
    m = M2Machine(SimStage(seed=0, fault="dead"), SIM_SMF)
    m.home(); m.align()
    assert m.state == State.ERROR and m.last_error.code == "E400"


def test_door_open_blocks_motion():
    st = SimStage(seed=0)
    st.interlock_ok = lambda: False
    m = M2Machine(st, SIM_SMF)
    m.home()
    assert m.state == State.ERROR and m.last_error.code == "E100"


def test_illegal_transition_rejected():
    m = M2Machine(SimStage(seed=0), SIM_SMF)
    m.align()  # HOME 없이 정렬 시도
    assert m.state == State.ERROR


def test_full_process_records_fix_losses():
    m = M2Machine(SimStage(seed=3), SIM_SMF)
    m.home(); m.align(); m.cure_and_release()
    assert m.state == State.DONE
    assert set(m.powers) == {"aligned", "cured", "released"}


def test_recipe_validation():
    validate({"bond_force_N": 3.0, "bond_temp_C": 80}, "edu")
    with pytest.raises(RecipeError):
        validate({"bond_temp_C": 400}, "edu")
    validate({"bond_temp_C": 400}, "hw")


def test_pid_tracks_first_order_plant():
    pid = PID(2.0, 4.0, 0.0, dt=0.01, out_min=0, out_max=60)
    y = 0.0
    for _ in range(2000):
        u = pid.update(5.0, y)
        y += (u - y) * 0.05  # 1차 지연 플랜트
    assert abs(y - 5.0) < 0.05
