// 海洋標籤（不碰 DOM）：裝飾性的海域名稱，位置為經緯度，rank 越小越早出現。
// 譯名採台灣通行寫法。日後若底圖提供海域名稱，改由資料驅動。

export const SEAS = Object.freeze([
  { id: 'atlantic', zh: '大西洋', en: 'Atlantic Ocean', lon: -17, lat: 46, rank: 1 },
  { id: 'mediterranean', zh: '地中海', en: 'Mediterranean Sea', lon: 18, lat: 33.8, rank: 1 },
  { id: 'north-sea', zh: '北海', en: 'North Sea', lon: 3, lat: 56, rank: 1 },
  { id: 'baltic', zh: '波羅的海', en: 'Baltic Sea', lon: 19.8, lat: 55.8, rank: 1, angle: -30 },
  { id: 'black-sea', zh: '黑海', en: 'Black Sea', lon: 34, lat: 43.3, rank: 1 },
  { id: 'norwegian-sea', zh: '挪威海', en: 'Norwegian Sea', lon: 2, lat: 67, rank: 2 },
  { id: 'biscay', zh: '比斯開灣', en: 'Bay of Biscay', lon: -5, lat: 45.2, rank: 2 },
  { id: 'adriatic', zh: '亞得里亞海', en: 'Adriatic Sea', lon: 15.6, lat: 42.9, rank: 2, angle: 38 },
  { id: 'aegean', zh: '愛琴海', en: 'Aegean Sea', lon: 25, lat: 38.8, rank: 2 },
  { id: 'tyrrhenian', zh: '第勒尼安海', en: 'Tyrrhenian Sea', lon: 12, lat: 40, rank: 3 },
  { id: 'ionian', zh: '愛奧尼亞海', en: 'Ionian Sea', lon: 18.6, lat: 37.6, rank: 3 },
  { id: 'channel', zh: '英吉利海峽', en: 'English Channel', lon: -2.5, lat: 50.0, rank: 3, angle: -12 },
  { id: 'red-sea', zh: '紅海', en: 'Red Sea', lon: 37.6, lat: 21.5, rank: 3, angle: 58 },
  { id: 'barents', zh: '巴倫支海', en: 'Barents Sea', lon: 38, lat: 71, rank: 3 },
]);
