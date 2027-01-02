// 我的車：車種、顏色、車牌格式。使用者頁和管理頁共用。
// 車號查不到真正的車型（那是監理機關的個資），所以只從車牌字首看得出來的才自動選，其他由車主自己選。
window.SP_CARS = (function () {
  var T = { sedan: ['轎車', 'sedan'], suv: ['休旅車', 'SUV'], hatch: ['掀背車', 'hatchback'], van: ['廂型車', 'van'], pickup: ['貨卡', 'pickup'], ev: ['電動車', 'electric car'], taxi: ['計程車', 'taxi'] };
  var C = { white: ['白色', 'White', 0xeef1f4], black: ['黑色', 'Black', 0x1b2229], silver: ['銀色', 'Silver', 0xa9b4be], gray: ['灰色', 'Gray', 0x59656f], red: ['紅色', 'Red', 0xb3262b], blue: ['藍色', 'Blue', 0x1f5f9f], green: ['綠色', 'Green', 0x2c6e52], yellow: ['黃色', 'Yellow', 0xf4b400], brown: ['棕色', 'Brown', 0x6e4a34] };
  var en = function () { return window.SP_LANG === 'en' ? 1 : 0; };
  return {
    TYPES: Object.keys(T), COLORS: Object.keys(C),
    typeName: function (t) { return (T[t] || T.sedan)[en()]; }, colorName: function (c) { return (C[c] || C.white)[en()]; }, hex: function (c) { return (C[c] || C.white)[2]; },
    // 「白色休旅車」／"White SUV"
    name: function (o) { return this.colorName(o.color) + (en() ? ' ' : '') + this.typeName(o.type); },
    // 整理成有橫線的車號；格式不對回傳空字串
    plate: function (s) {
      s = String(s || '').normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');
      var m = s.match(/^([A-Z]{2,3})(\d{3,4})$/) || s.match(/^(\d{3,4})([A-Z]{2,3})$/) || s.match(/^((?=.*[A-Z])[A-Z0-9]{2})(\d{4})$/) || s.match(/^(\d{4})((?=.*[A-Z])[A-Z0-9]{2})$/);
      return m ? m[1] + '-' + m[2] : '';
    },
    // 新式車牌（三個英文＋四個數字）的字首：E＝電動、T＝計程車、R＝租賃車
    guess: function (p) {
      if (!/^[A-Z]{3}-\d{4}$/.test(p)) return null;
      if (/^EA[A-L]/.test(p)) return { type: 'ev', why: ['E 開頭是電動車', 'E means electric'][en()] };
      if (/^(EAM|T)/.test(p)) return { type: 'taxi', color: 'yellow', why: ['這是計程車的車牌', 'This is a taxi plate'][en()] };
      if (/^RE/.test(p)) return { type: 'ev', why: ['這是電動租賃車的車牌', 'This is an electric rental plate'][en()] };
      if (/^R/.test(p)) return { why: ['R 開頭是租賃車，請選車型', 'R means rental. Pick the shape'][en()] };
      if (/^(E[M-Z]|L|S)/.test(p)) return { why: ['這看起來是機車車牌，這裡只停汽車', 'This looks like a motorcycle plate. This lot is for cars'][en()] };
      return null;
    },
    // 紀錄還算不算這台車：車位要有車，而且紀錄不能比這次停入早太多
    // 有到達記錄：紀錄要在這次停入前後 10 分鐘內，否則是上一輛車的；沒有到達記錄：只信 24 小時內的紀錄
    fits: function (r, occupied, arrived, now) { if (!r || r.off || !T[r.type] || !occupied || now - r.ts > 864e5) return false; return arrived ? r.ts >= arrived - 10 * 60000 : true; }
  };
})();
