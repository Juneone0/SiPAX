// SiPAX 미니 M2 능동 광정렬 리그 펌웨어 (Arduino Uno/Nano)
// - 2축 마이크로 리니어 스테이지 (A4988/DRV8825, 1/16 마이크로스텝)
// - 포토다이오드 + TIA → A0
// - 도어 인터록 스위치(D9, 닫힘=LOW), 비상정지(D10, 눌림=LOW, NC 배선 권장)
// - 리밋 스위치 X(D11) / Y(D12), 닿으면 LOW
// 프로토콜은 software/control/sipax/hw_serial.py 주석 참고.

const int X_STEP = 2, X_DIR = 3, Y_STEP = 4, Y_DIR = 5, EN = 8;
const int DOOR = 9, ESTOP = 10, X_LIM = 11, Y_LIM = 12, LASER = 7;
const int PD = A0;

const long MAX_STEPS = 1300;          // 소프트 리밋 (스테이지 행정에 맞게 수정)
const unsigned int STEP_US = 600;     // 스텝 간격 (속도)
long xs = 0, ys = 0;
bool homed = false;

bool doorClosed() { return digitalRead(DOOR) == LOW; }
bool estopOn()    { return digitalRead(ESTOP) == HIGH; }  // NC 접점: 끊기면 HIGH

void driversOff() { digitalWrite(EN, HIGH); digitalWrite(LASER, LOW); }
void driversOn()  { digitalWrite(EN, LOW);  digitalWrite(LASER, HIGH); }

// 한 스텝 이동. 매 스텝마다 안전 확인 → 실패 시 에러 코드 반환
int stepAxis(int stepPin, int dirPin, int dir) {
  if (estopOn())     { driversOff(); return 2; }
  if (!doorClosed()) { driversOff(); return 1; }
  digitalWrite(dirPin, dir > 0 ? HIGH : LOW);
  digitalWrite(stepPin, HIGH); delayMicroseconds(4);
  digitalWrite(stepPin, LOW);  delayMicroseconds(STEP_US);
  return 0;
}

const char* errName(int e) { return e == 1 ? "ERR INTERLOCK" : "ERR ESTOP"; }

int moveTo(long tx, long ty) {
  // 백래시 보정: 항상 + 방향으로 마지막 접근
  const long BL = 20;
  long ax = (tx < xs) ? tx - BL : tx, ay = (ty < ys) ? ty - BL : ty;
  long px[2] = {ax, tx}, py[2] = {ay, ty};
  for (int k = 0; k < 2; k++) {
    while (xs != px[k] || ys != py[k]) {
      if (xs != px[k]) { int d = px[k] > xs ? 1 : -1; int e = stepAxis(X_STEP, X_DIR, d); if (e) return e; xs += d; }
      if (ys != py[k]) { int d = py[k] > ys ? 1 : -1; int e = stepAxis(Y_STEP, Y_DIR, d); if (e) return e; ys += d; }
    }
  }
  return 0;
}

int homeAxis(int stepPin, int dirPin, int limPin) {
  long n = 0;
  while (digitalRead(limPin) == HIGH) {
    int e = stepAxis(stepPin, dirPin, -1); if (e) return e;
    if (++n > MAX_STEPS * 2 + 200) return 3;  // 리밋 스위치 고장
  }
  for (int i = 0; i < 40; i++) stepAxis(stepPin, dirPin, +1);  // 스위치에서 이탈
  return 0;
}

void setup() {
  pinMode(X_STEP, OUTPUT); pinMode(X_DIR, OUTPUT);
  pinMode(Y_STEP, OUTPUT); pinMode(Y_DIR, OUTPUT);
  pinMode(EN, OUTPUT); pinMode(LASER, OUTPUT);
  pinMode(DOOR, INPUT_PULLUP); pinMode(ESTOP, INPUT_PULLUP);
  pinMode(X_LIM, INPUT_PULLUP); pinMode(Y_LIM, INPUT_PULLUP);
  driversOff();
  Serial.begin(115200);
  Serial.println("# SiPAX M2 rig ready. Commands: S | H | M x y | P n | X");
}

// ---- 시리얼 줄 입력 ----------------------------------------------------
// 글자가 한 글자씩 늦게 들어와도(터미널식 시리얼 모니터) 줄 끝(\n 또는 \r)이
// 올 때까지 모았다가 처리한다. 빈 줄은 무시, 소문자도 허용.
char buf[40];
byte blen = 0;

void handle(char* line);

void loop() {
  while (Serial.available()) {
    char ch = Serial.read();
    if (ch == '\n' || ch == '\r') {
      buf[blen] = '\0';
      if (blen > 0) handle(buf);
      blen = 0;
    } else if (blen < sizeof(buf) - 1) {
      buf[blen++] = toupper(ch);
    }
  }
}

void handle(char* line) {
  while (*line == ' ') line++;              // 앞 공백 제거
  char c = line[0];
  if (c == '\0') return;

  if (c == 'S') {
    Serial.print("S "); Serial.print(doorClosed() ? 1 : 0); Serial.print(' ');
    Serial.print(estopOn() ? 1 : 0); Serial.print(' ');
    Serial.print(xs); Serial.print(' '); Serial.println(ys);
  } else if (c == 'P') {
    int n = 1; sscanf(line + 1, "%d", &n); n = constrain(n, 1, 128);
    long sum = 0; for (int i = 0; i < n; i++) sum += analogRead(PD);
    Serial.print("P "); Serial.println((float)sum / n, 2);
  } else if (c == 'X') {
    driversOff(); Serial.println("OK X");
  } else if (c == 'H') {
    driversOn();
    int e = homeAxis(X_STEP, X_DIR, X_LIM); if (!e) e = homeAxis(Y_STEP, Y_DIR, Y_LIM);
    if (e == 3) { driversOff(); Serial.println("ERR LIMITSW"); return; }
    if (e) { Serial.println(errName(e)); return; }
    xs = ys = 0; homed = true; Serial.println("OK H");
  } else if (c == 'M') {
    long tx, ty;
    if (sscanf(line + 1, "%ld %ld", &tx, &ty) != 2) { Serial.println("ERR CMD M x y"); return; }
    if (!homed) { Serial.println("ERR NOTHOMED"); return; }
    if (tx < 0 || ty < 0 || tx > MAX_STEPS || ty > MAX_STEPS) { Serial.println("ERR LIMIT"); return; }
    driversOn();
    int e = moveTo(tx, ty);
    if (e) { homed = false; Serial.println(errName(e)); return; }
    Serial.print("OK M "); Serial.print(xs); Serial.print(' '); Serial.println(ys);
  } else {
    // 받은 내용을 그대로 보여 줘서 원인을 알 수 있게 (한글 입력 상태 등)
    Serial.print("ERR CMD '"); Serial.print(line); Serial.println("' (S/H/M/P/X)");
  }
}
