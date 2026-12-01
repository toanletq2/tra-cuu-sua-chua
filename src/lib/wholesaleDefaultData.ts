export interface DefaultSupplierSeed {
  id: string;
  name: string;
  note: string;
  sortOrder: number;
  rawText: string;
  batteryRawText: string;
}

export const DEFAULT_SUPPLIER_SEEDS: DefaultSupplierSeed[] = [
  {
    id: 'lk-hung-phong',
    name: 'LK Hùng Phong',
    note: 'Zalo đặt hàng: 0908 111 222 · Giao nhanh 30p',
    sortOrder: 0,
    rawText: `iPhone:
• ip 11: 280k JK - 460k GX - 850k Zin ép kính
• ip 12 / 12pro: 420k Incell - 780k GX - 1.380k Zin
• ip 12pm: 480k JK - 920k GX - 1.750k Zin bóc máy
• ip 13pm: 650k LCD - 1.450k OLED - 3.650k Zin

Samsung:
• ss a50/a50s/a30s: 220 (qx) - 550 (ic) - 920 (zin khung)
• ss s22 utr: 2.950k OLED - 4.650k Zin khung
• ss a12: 185k Thường - 320k Zin

Oppo / Realme:
• op a15 / rm c11 2021: 175k QX - 290k Zin
• op reno5: 380k LCD - 790k OLED - 1.250k Zin khung
• rm c21y: 190k Incell - 310k Zin

Xiaomi / Vivo:
• rmn11: 245k LCD - 590k OLED - 960k Zin khung
• vv y20: 180k QX - 300k Zin`,
    batteryRawText: `iPhone:
• ip 11: 135k (EU) - 185k (DLC)
• ip 12 / 12pro: 155k - 205k
• ip 12pm: 165k - 215k
• ip 13pm: 195k (không cổ) - 275k (sàng cổ)

Samsung:
• ss a50/a50s/a30s: 95k
• ss a12: 90k (thường) - 130k (zin)

Oppo / Realme:
• op a15 / rm c11 2021: 85k

Xiaomi / Vivo:
• rmn11: 110k (chuẩn) - 150k (Deji)
• vv y20: 90k`,
  },
  {
    id: 'ncc-a-khai',
    name: 'NCC A Khải',
    note: 'Chuyên màn OLED / Zin · Bao test 7 ngày',
    sortOrder: 1,
    rawText: `iPhone:
• iPhone 11: 295k ZY - 440k GX - 820k Zin hãng
• iPhone 12 / 12 Pro: 410k RJ - 750k GX - 1.420k Zin
• iPhone 12 Pro Max: 495k JK - 890k GX - 1.680k Zin ép kính
• iPhone 13 Pro Max: 680k LCD - 1.390k HEX - 3.550k Zin bóc máy

Samsung:
• ss a50 / a50s: 225 qx, 480 ic, 890 zin khung
• s22 ultra: 2.850k AMOLED - 4.500k Zin có khung
• a12: 175k LCD - 335k Zin

Oppo / Realme:
• op a15 / rl c11 2021: 170k LCD - 275k Zin
• reno 5: 395k Incell - 760k 2IC - 1.290k Zin
• rl c21y: 185k QX - 305k Zin

Xiaomi / Vivo:
• redmi note 11: 250k Thường - 560k AMOLED - 940k Zin
• vivo y20: 175k LCD - 295k Zin`,
    batteryRawText: `iPhone:
• iPhone 11: 140k (chuẩn) - 180k (Pisen)
• iPhone 12 / 12 Pro: 150k (EU) - 195k (Bison)
• iPhone 12 Pro Max: 160k (phôi) - 210k (DLC)
• iPhone 13 Pro Max: 205k (không cổ) - 265k (nguyên hộp)

Samsung:
• ss a50/a50s: 90k - 135k
• ss a12: 95k

Oppo / Realme:
• op a15 / rl c11 2021: 80k (loại 1) - 120k (zin)

Xiaomi / Vivo:
• redmi note 11: 105k - 145k
• vivo y20: 85k`,
  },
  {
    id: 'lk-le-tin',
    name: 'LK Lê Tín',
    note: 'Kho sỉ Android & iPhone · Chốt đơn trước 18h',
    sortOrder: 2,
    rawText: `iPhone:
• ip 11: 265k DD - 475k OLED - 870k Zin
• ip 12pm: 460k ZY - 940k GX - 1.790k Zin
• ip 13pm: 620k Incell - 1.480k GX - 3.700k Zin

Samsung:
• ss a50/a50s/a30s: 215k QX - 520k OLED - 950k Zin
• ss a12: 180k QX - 310k Zin

Oppo / Realme:
• op a15 / rm c11 2021: 180k QX - 285k Zin
• op reno5: 365k QX - 810k OLED - 1.220k Zin khung

Xiaomi / Vivo:
• rmn 11: 235k QX - 610k IC - 990k Zin
• vv y20: 170k QX - 315k Zin`,
    batteryRawText: `iPhone:
• ip 11: 130k - 190k
• ip 12pm: 170k - 220k
• ip 13pm: 190k (phôi) - 280k (DLC)

Samsung:
• ss a50/a50s/a30s: 88k
• ss a12: 85k

Oppo / Realme:
• op a15 / rm c11 2021: 82k

Xiaomi / Vivo:
• rmn 11: 100k (thường) - 155k (dung lượng cao)
• vv y20: 88k`,
  },
];

