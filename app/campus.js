// Positions are percentages of the official campus image, before cropping.
export const campusAreas = {
  medicine: [29.6, 20.5, 46.4, 73.9],
  full: [0, 0, 100, 100],
};

export const campusPlaces = [
  {
    id: 'new-m', mark: 'M', point: [44.6, 48.7], name: '新M号館', building: '新M号館',
    note: '医学部の講義・実習棟。IPE棟と並び、右隣の区画にM1〜M7号館があります。',
  },
  {
    id: 'l1', mark: '1', point: [70.2, 41.5], name: 'L1号館', building: 'L1号館', cafeteria: true,
    note: '一般教育棟。中央図書館とL2号館の間にあり、学食とコンビニも入っています。',
  },
  {
    id: 'l2', mark: '2', point: [68.7, 36.8], name: 'L2号館', building: 'L2号館',
    note: 'L1号館の北隣。一般教育の教室や学習サポートセンター（ASC）があります。',
  },
  {
    id: 'ipe', mark: '3', point: [48.2, 55], name: 'IPE棟', building: '臨床教育研究棟（IPE）', cafeteria: true,
    note: '新M号館のすぐ南側。IPEホール、スキルスラボ、学食・コンビニがあります。',
  },
  {
    id: 'hospital', mark: '4', point: [43, 67], name: '大学病院本館', hospitalMap: true,
    note: 'IPE棟から構内道路を挟んだ南側にあります。本館の両側に東館と西館が隣接しています。',
  },
  {
    id: 'a1', mark: '5', point: [53.8, 36.5], name: 'A1号館', building: 'A1号館',
    note: '新M号館の北側に並ぶ医療衛生学部の建物。A1号館はA2号館の左隣です。',
  },
  {
    id: 'old-m', mark: '6', point: [61, 53.2], name: 'M1〜M7号館',
    note: '新M号館・IPE棟の右隣にまとまる医学部の建物。中央図書館を目印に位置を確認できます。',
  },
  {
    id: 'library', mark: '7', point: [69.3, 49.6], name: '中央図書館',
    note: 'L1号館の南側、M1〜M7号館の右上にある扇形の建物です。',
  },
  {
    id: 'bus', mark: '8', point: [58.5, 74.2], name: '路線バスのりば', aliases: 'バス停 バス乗り場',
    note: '「北里大学病院・北里大学」の病院前のりば。病院本館・東館の車寄せ側に並んでいます。',
  },
  {
    id: 'gate', mark: '9', point: [68.5, 85.7], name: '大学正門',
    note: '病院前の道路沿い。地図の下辺にあり、病院正門より右側です。',
  },
  {
    id: 'gym', mark: '10', point: [36.8, 31.1], name: '総合体育館', building: '総合体育館',
    note: '新M号館から北西にある体育館です。アリーナやトレーニングルームがあります。',
  },
  {
    id: 'field', mark: '11', point: [16, 10], name: '第一総合グラウンド', building: '第一総合グラウンド',
    note: '全体図の左上、西門の近くにあります。テニスコートもこの区画です。',
  },
];
