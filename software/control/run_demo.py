"""SiPAX M2 데모 실행기.

  python run_demo.py                 # 디지털 트윈(시뮬)으로 전체 공정
  python run_demo.py --faults        # 에러 시나리오 시연 (신호 없음/센서 고장/도어 열림)
  python run_demo.py --port COM5     # 미니 리그 실물 구동
  python run_demo.py --repeat 30     # 반복 정밀도 30회 측정 (KPI ±1 µm)
"""
import argparse
import math
import statistics
import sys

from sipax.machine import M2Machine, State
from sipax.logger import RunLogger
from sipax.plant_sim import SimStage
from sipax.presets import RIG, SIM_SMF


def printer(kind, *a):
    if kind == "state":
        print(f"  [상태] {a[0]} → {a[1]}")
    elif kind == "error":
        print(f"  [에러] {a[0]}\n         복구 방법: {a[1]}")


def one_run(stage, params, logdir, tag="m2"):
    log = RunLogger(logdir, tag)
    m = M2Machine(stage, params, log, on_event=printer)
    m.home()
    m.align()
    if m.state == State.ALIGNED:
        m.cure_and_release()
    paths = log.save()
    return m, paths


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--faults", action="store_true")
    ap.add_argument("--repeat", type=int, default=0)
    ap.add_argument("--logdir", default="logs")
    a = ap.parse_args()

    if a.port:
        from sipax.hw_serial import SerialStage
        st = SerialStage(a.port)
        m, paths = one_run(st, RIG, a.logdir, "rig")
        st.close()
        print(m.state.value, m.powers, paths)
        return

    if a.repeat:
        errs, times = [], []
        for i in range(a.repeat):
            st = SimStage(seed=a.seed + i, drift_um_per_s=0.02)
            m = M2Machine(st, SIM_SMF)
            m.home(); m.align()
            if m.state != State.ALIGNED:
                print("실패:", m.last_error); continue
            errs.append(math.hypot(m.result.x - st.peak[0], m.result.y - st.peak[1]))
            times.append(m.result.sim_time_s)
        print(f"{len(errs)}/{a.repeat}회 성공")
        print(f"정렬 오차 평균 {statistics.mean(errs):.3f} µm, 최대 {max(errs):.3f} µm, "
              f"3σ {3 * statistics.pstdev(errs):.3f} µm (KPI ±1 µm)")
        print(f"정렬 시간(시뮬) 평균 {statistics.mean(times):.2f} s")
        return

    if a.faults:
        scen = [
            ("신호 없음 (광원 OFF 상황)", SimStage(seed=a.seed, p_max_dbm=-60)),
            ("파워미터 고장", SimStage(seed=a.seed, fault="dead")),
            ("검출기 포화", SimStage(seed=a.seed, fault="saturate")),
        ]
        for name, st in scen:
            print(f"\n=== 시나리오: {name}")
            one_run(st, SIM_SMF, None)

        print("\n=== 시나리오: 정렬 중 도어 열림")
        st = SimStage(seed=a.seed)
        n = {"c": 0}
        def door():
            n["c"] += 1
            return n["c"] < 40
        st.interlock_ok = door
        one_run(st, SIM_SMF, None)
        return

    st = SimStage(seed=a.seed, drift_um_per_s=0.02)
    print(f"디지털 트윈: 실제 최대점 ({st.peak[0]:.2f}, {st.peak[1]:.2f}) µm (알고리즘은 모름)")
    m, paths = one_run(st, SIM_SMF, a.logdir)
    r = m.result
    print(f"\n정렬 결과 ({r.x:.2f}, {r.y:.2f}) µm, {r.power_dbm:.2f} dBm, "
          f"측정 {r.reads}회, 시뮬 시간 {r.sim_time_s:.2f} s")
    print(f"위치 오차 {math.hypot(r.x - st.peak[0], r.y - st.peak[1]):.3f} µm")
    print("고정 단계 광파워:", {k: round(v, 2) for k, v in m.powers.items()})
    print("로그:", paths)


if __name__ == "__main__":
    sys.exit(main())
