"""정렬 파라미터 프리셋. 시뮬(실제 SMF 스케일)과 미니 리그(mm 스케일 빔)."""
from .alignment import AlignParams

# SiPAX M2 설계값: w0 5.2 µm 단일모드 광섬유
SIM_SMF = AlignParams()

# 미니 리그: LED/레이저 + 핀홀 + 포토다이오드, 빔 반경 약 300 µm
RIG = AlignParams(detect_dbm=-25.0, spiral_step=400.0, spiral_max_r=5000.0,
                  coarse_range=1500.0, coarse_step=200.0,
                  fine_range=300.0, fine_step=40.0,
                  climb_start=20.0, min_step=9.4,
                  n_avg=8, settle_s=0.05, sat_dbm=0.5, passes=1)
