"""이산 PID (안티와인드업, 미분 킥 방지, 출력 제한). M1 하중·온도 루프용."""


class PID:
    def __init__(self, kp, ki, kd, dt=0.01, out_min=0.0, out_max=1.0):
        self.kp, self.ki, self.kd, self.dt = kp, ki, kd, dt
        self.out_min, self.out_max = out_min, out_max
        self.reset()

    def reset(self):
        self.i = 0.0
        self.prev_meas = None

    def update(self, setpoint, meas):
        e = setpoint - meas
        d = 0.0 if self.prev_meas is None else -(meas - self.prev_meas) / self.dt
        self.prev_meas = meas
        u_unsat = self.kp * e + self.i + self.kd * d
        u = min(max(u_unsat, self.out_min), self.out_max)
        # 조건부 적분: 포화 방향으로는 적분 중지 (안티와인드업)
        if u == u_unsat or (u_unsat > self.out_max and e < 0) or \
                (u_unsat < self.out_min and e > 0):
            self.i += self.ki * e * self.dt
        return u
