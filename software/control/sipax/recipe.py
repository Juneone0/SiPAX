"""레시피 입력 범위 검증. 교육생 입력은 적용 전에 반드시 여기서 검사한다.

하드웨어 사양과 교육 시연 조건을 분리 (중간 보고서 표 4).
"""
from .errors import RecipeError

LIMITS = {
    "edu": {"bond_force_N": (0.5, 5.0), "bond_temp_C": (25, 80),
            "hold_s": (1, 30), "coarse_range_um": (5, 60),
            "fine_step_um": (0.2, 5), "n_avg": (1, 32)},
    "hw":  {"bond_force_N": (1.0, 50.0), "bond_temp_C": (25, 400),
            "hold_s": (1, 120), "coarse_range_um": (5, 150),
            "fine_step_um": (0.05, 5), "n_avg": (1, 128)},
}


def validate(recipe: dict, mode="edu") -> dict:
    lim = LIMITS[mode]
    errs = []
    for k, v in recipe.items():
        if k not in lim:
            errs.append(f"알 수 없는 항목 '{k}'")
            continue
        lo, hi = lim[k]
        if not isinstance(v, (int, float)) or not (lo <= v <= hi):
            errs.append(f"{k}={v} (허용 {lo}–{hi}, {mode} 모드)")
    if errs:
        raise RecipeError("; ".join(errs))
    return recipe
