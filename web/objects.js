import { Euler } from 'three';

// Mass (and friction where given) is what the SimReady file records. Friction marked `assumed` and every crush
// limit are this lab's own estimates: the files hold no such value.
export const objects = [
  { model: 'food_beverage_can_n01', name: '빈 캔', mass: 0.04319, friction: 0.35, assumed: true, crush: 150, note: '가볍지만 세게 쥐면 찌그러집니다.' },
  { model: 'misc_golfBall_a01', name: '골프공', mass: 0.1416, friction: 0.35, assumed: true, crush: 0, note: '닿는 면적이 작습니다. 휜 패드가 유리합니다.' },
  { model: 'food_beverage_bottledWater_f01', name: '생수병', mass: 0.171951, friction: 0.4, crush: 200, note: '키가 커서 짧은 손가락은 목만 잡습니다.' },
  { model: 'kitchenware_cup_d01', name: '도자기 컵', mass: 1.160843, friction: 0.4, assumed: true, crush: 0, note: '가장 무겁고 가장 넓습니다.' },
  { model: 'handTool_hammer_rubberMallet_a01', name: '고무망치', mass: 0.584761, friction: 0.8, crush: 0, turn: new Euler(0, Math.PI / 2, 0), grip: '손잡이 폭 최대 47 mm', note: '무거운 머리가 손잡이를 비틉니다.' },
  { model: 'box_glove_a01', name: '장갑 상자', mass: 0.0828, friction: 0.7, crush: 200, turn: new Euler(-Math.PI / 2, 0, -Math.PI / 2), note: '세워 둔 종이 상자. 옆면이 약합니다.' }
];
