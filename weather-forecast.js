// ===== PKRU Air Quality — พยากรณ์อากาศและฝุ่น PM2.5 หน้าแรก =====
// ข้อมูลทั้งหมดจากเซิร์ฟเวอร์ Aerolink (ชุดเดียวกับ Discord และ Grafana) — เว็บไม่คำนวณพยากรณ์เอง
//   - ค่าปัจจุบัน (/api/latest): ค่าเฉลี่ย 15 นาทีล่าสุดต่ออาคาร (PM2.5, PM10, PM1.0, อุณหภูมิ, ความชื้น) — ไม่มีเซนเซอร์แสง (BH1750)
//   - พยากรณ์ (/api/forecast): โมเดล Prophet ล่วงหน้า 5 วัน (PM2.5, อุณหภูมิ, ความชื้น) รันใหม่ทุกชั่วโมง
//       hourly = รายชั่วโมง + ช่วงความเชื่อมั่น 80% (แถบจาง) · daily = สรุปรายวันตามเวลาไทย
//   - "เฉลี่ยทุกจุด" = ค่าเฉลี่ยของทุกอาคารในชั่วโมงเดียวกัน · เลือกอาคารเดียวได้ (ตรงกับตัวเลขรายอาคารใน Discord)
// ✏️ ปรับค่าได้ที่ FORECAST_CONFIG ด้านล่าง
// ลบส่วนนี้ออก: ลบ <section class="forecast-section"> และบรรทัดที่โหลด weather-forecast.css, weather-forecast.js ใน index.html
(function () {
    'use strict';

    const FORECAST_CONFIG = {
        days: 5,                  // จำนวนวันในแท็บ
        slots: 9,                 // จำนวนช่องรายชั่วโมงที่แสดง
        forecastMinutes: 15,      // ดึงผลพยากรณ์ใหม่ทุกกี่นาที (เซิร์ฟเวอร์คำนวณใหม่ทุกชั่วโมง)
        latestSeconds: 60,        // ดึงค่าเฉลี่ย 15 นาทีใหม่ทุกกี่วินาที
    };

    const root = document.getElementById('pkruForecast');
    if (!root) return;
    const API = window.PKRU_API || { enabled: false };
    const HOUR = 3600e3;
    const ALL = 'all';
    const NODE_COUNT = Math.max(1, Object.keys((API.config && API.config.devices) || {}).length || 3);

    // ล้างแคชของวิธีพยากรณ์แบบเดิม (คำนวณในเบราว์เซอร์จาก /api/history)
    try { ['pkru_sensor_history_v2', 'pkru_forecast_v2', 'pkru_forecast_v1', 'pkru_pm_history_v1'].forEach(k => localStorage.removeItem(k)); } catch { /* ignore */ }

    // ---------- ภาษา ----------
    const lang = () => (window.PKRU_LANG === 'en' ? 'en' : 'th');
    const TXT = {
        th: {
            badge: 'พยากรณ์อากาศและฝุ่น', title: 'คุณภาพอากาศรอบมหาวิทยาลัย',
            sub: 'ค่าเฉลี่ย 15 นาทีจากเครื่องวัดของ มรภ.ภูเก็ต พร้อมพยากรณ์ PM2.5 อุณหภูมิ และความชื้นล่วงหน้า 5 วัน',
            today: 'วันนี้', hourly: 'พยากรณ์รายชั่วโมง', hourlyDay: 'พยากรณ์ทั้งวัน', station: 'จุดตรวจวัด', allStations: 'เฉลี่ยทุกจุด',
            feels: 'รู้สึกเหมือน', humidity: 'ความชื้น', humAvg: 'ความชื้นเฉลี่ย', temp: 'อุณหภูมิ', tempRange: 'อุณหภูมิ สูง/ต่ำ',
            pm10: 'PM10', pm1: 'PM1.0', nextHour: 'ชั่วโมงหน้า', online: 'ออนไลน์', updated: 'อัปเดต',
            heatMax: 'รู้สึกร้อนสุด', pmMax: 'PM2.5 สูงสุด', pmMin: 'PM2.5 ต่ำสุด', over: 'เกินเกณฑ์ 37.5', hoursUnit: 'ชม.',
            avgDay: 'ค่าพยากรณ์เฉลี่ยทั้งวัน', peakAt: 'เวลา',
            now: 'ตอนนี้', sensor: 'เฉลี่ย 15 นาที', noLive: 'ไม่มีข้อมูล', forecastChip: 'ค่าพยากรณ์',
            modePm: 'PM2.5', modeTemp: 'อุณหภูมิ', band: 'แถบจาง = ช่วงที่ค่าน่าจะอยู่ (80%)', watch: 'เกณฑ์เฝ้าระวัง 37.5',
            loading: 'กำลังดึงข้อมูลจากเครื่องวัด…',
            apiOff: 'ยังไม่ได้ตั้งค่า API ของเซนเซอร์ (config.js)',
            error: 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ — ระบบจะลองใหม่อัตโนมัติ', retry: 'ลองอีกครั้ง',
            noLiveText: 'ไม่มีข้อมูลจากเครื่องวัดใน 15 นาทีล่าสุด',
            measuredAt: tm => `ค่าเฉลี่ย 15 นาที · ส่งล่าสุด ${tm}`,
            mProphet: (d, at) => `พยากรณ์ด้วยโมเดล Prophet จากข้อมูลจริงของเครื่องวัด${d ? ` ${d} วัน` : ''} อัปเดตทุกชั่วโมง` + (at ? ` · คำนวณเมื่อ ${at}` : ''),
            mCollect: 'กำลังรวบรวมข้อมูล — ต้องมีข้อมูลจริงอย่างน้อย 48 ชั่วโมงจึงจะพยากรณ์ได้',
            mWait: 'กำลังโหลดผลพยากรณ์…',
            mFail: 'ดึงผลพยากรณ์จากเซิร์ฟเวอร์ไม่ได้ ระบบจะลองใหม่อัตโนมัติ',
            mNoStation: 'ยังไม่มีผลพยากรณ์ของจุดนี้',
            sources: 'ข้อมูลทั้งหมดจากเครื่องวัด มรภ.ภูเก็ต ผ่าน Aerolink API — ตัวเลขชุดเดียวกับ Discord และ Grafana',
            days: ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัส', 'ศุกร์', 'เสาร์'],
            levels: ['ดีมาก', 'ดี', 'ปานกลาง', 'เริ่มมีผลกระทบต่อสุขภาพ', 'มีผลกระทบต่อสุขภาพ'],  // ชื่อเดียวกับ pm2_5_level ของ API
            advice: ['ทำกิจกรรมกลางแจ้งได้ตามปกติ', 'ทำกิจกรรมกลางแจ้งได้ตามปกติ', 'ผู้มีโรคประจำตัวควรระวัง', 'ควรสวมหน้ากากอนามัย', 'งดกิจกรรมกลางแจ้ง ปิดหน้าต่าง'],
        },
        en: {
            badge: 'Air & weather forecast', title: 'Air quality around campus',
            sub: '15-minute averages from the PKRU monitors with a 5-day PM2.5, temperature and humidity forecast',
            today: 'Today', hourly: 'Hourly forecast', hourlyDay: 'Forecast for the day', station: 'Station', allStations: 'All stations',
            feels: 'Feels like', humidity: 'Humidity', humAvg: 'Avg. humidity', temp: 'Temperature', tempRange: 'High / low',
            pm10: 'PM10', pm1: 'PM1.0', nextHour: 'Next hour', online: 'Online', updated: 'Updated',
            heatMax: 'Hottest feel', pmMax: 'Peak PM2.5', pmMin: 'Lowest PM2.5', over: 'Above 37.5', hoursUnit: 'h',
            avgDay: 'Forecast daily average', peakAt: 'at',
            now: 'Now', sensor: '15-min average', noLive: 'No data', forecastChip: 'Forecast',
            modePm: 'PM2.5', modeTemp: 'Temperature', band: 'Shaded band = likely range (80%)', watch: 'Watch level 37.5',
            loading: 'Fetching data from the monitors…',
            apiOff: 'The sensor API is not configured (config.js)',
            error: 'Cannot reach the server — retrying automatically', retry: 'Try again',
            noLiveText: 'No data from the monitors in the last 15 minutes',
            measuredAt: tm => `15-min average · last report ${tm}`,
            mProphet: (d, at) => `Forecast by a Prophet model trained on${d ? ` ${d} days of` : ''} real monitor data, updated every hour` + (at ? ` · generated ${at}` : ''),
            mCollect: 'Collecting data — at least 48 hours of real data are needed before forecasting',
            mWait: 'Loading the forecast…',
            mFail: 'Could not load the forecast from the server — retrying automatically',
            mNoStation: 'No forecast for this station yet',
            sources: 'All values come from the PKRU monitors via the Aerolink API — the same numbers as Discord and Grafana',
            days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
            levels: ['Very good', 'Good', 'Moderate', 'Unhealthy for sensitive groups', 'Unhealthy'],
            advice: ['Outdoor activities are fine', 'Outdoor activities are fine', 'People with health conditions should take care', 'Wear a face mask', 'Avoid outdoor activities and close windows'],
        },
    };
    const t = k => TXT[lang()][k];

    // ---------- เกณฑ์ PM2.5 (กรมควบคุมมลพิษ — เหมือนแดชบอร์ดและเซิร์ฟเวอร์) ----------
    const PM_COLORS = ['#22d3ee', '#10b981', '#eab308', '#f97316', '#f43f5e'];
    const pmLevel = v => (v <= 15 ? 0 : v <= 25 ? 1 : v <= 37.5 ? 2 : v <= 75 ? 3 : 4);
    const pmColor = v => PM_COLORS[pmLevel(v)];

    // ---------- ไอคอนการ์ดย่อย ----------
    const TILE_ICON = {
        temp: '<path d="M10 4a2 2 0 1 1 4 0v10a4 4 0 1 1-4 0z"/>',
        humidity: '<path d="M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11z"/>',
        pm10: '<circle cx="7" cy="8" r="2"/><circle cx="16" cy="7" r="2.5"/><circle cx="9" cy="16" r="2.5"/><circle cx="17" cy="16" r="1.5"/>',
        pm1: '<circle cx="8" cy="9" r="1.2"/><circle cx="15" cy="7" r="1.5"/><circle cx="11" cy="15" r="1.5"/><circle cx="17" cy="15" r="1"/><circle cx="6" cy="16" r="1"/>',
        clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        online: '<path d="M5 12.5a10 10 0 0 1 14 0M8 15.5a6 6 0 0 1 8 0"/><circle cx="12" cy="18.5" r="1.2"/>',
        heat: '<path d="M10 4a2 2 0 1 1 4 0v10a4 4 0 1 1-4 0z"/><path d="M18 5c1 1.2 1 2.8 0 4M20.5 3.5c1.8 2 1.8 5 0 7"/>',
        up: '<path d="M4 17l5-5 4 4 7-8"/><path d="M15 8h5v5"/>',
        down: '<path d="M4 7l5 5 4-4 7 8"/><path d="M15 16h5v-5"/>',
        alert: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
    };
    const tileIcon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TILE_ICON[k]}</svg>`;

    // ---------- เวลา (Asia/Bangkok) ----------
    const bkkIso = ms => new Date(ms + 7 * HOUR).toISOString().slice(0, 16); // "2026-12-12T20:00" (เวลาไทย)
    const isoToMs = iso => Date.parse(`${iso}:00+07:00`);
    const hourOf = iso => +iso.slice(11, 13);
    const floorHour = ms => Math.floor(ms / HOUR) * HOUR;
    const todayBkk = () => bkkIso(Date.now()).slice(0, 10);
    function hourLabel(iso) {
        const h = hourOf(iso);
        if (lang() === 'th') return `${String(h).padStart(2, '0')}:00`;
        if (h === 0) return '12 a.m';
        if (h === 12) return '12 p.m';
        return h < 12 ? `${h} a.m` : `${h - 12} p.m`;
    }
    function clockLabel(ms = Date.now()) {
        const d = new Date(ms);
        return lang() === 'th'
            ? d.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' }) + ' น.'
            : d.toLocaleTimeString('en-US', { timeZone: 'Asia/Bangkok', hour: 'numeric', minute: '2-digit' });
    }
    // เวลา + วันที่ (ถ้าไม่ใช่วันนี้)
    function whenLabel(ms) {
        if (bkkIso(ms).slice(0, 10) === todayBkk()) return clockLabel(ms);
        const d = new Date(ms).toLocaleDateString(lang() === 'th' ? 'th-TH' : 'en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short' });
        return `${d} ${clockLabel(ms)}`;
    }
    function dayName(dateStr, i) {
        if (i === 0 && dateStr === todayBkk()) return t('today');
        const [y, m, d] = dateStr.split('-').map(Number);
        return t('days')[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    }
    function dateLabel(dateStr) {
        const [y, m, d] = dateStr.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(lang() === 'th' ? 'th-TH' : 'en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short' });
    }

    // ---------- ตัวช่วย ----------
    const num = v => typeof v === 'number' && Number.isFinite(v);
    const r0 = v => (num(v) ? Math.round(v) : '--');
    const r1 = v => (num(v) ? v.toFixed(1) : '--');
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const avg = arr => { const a = arr.filter(num); return a.length ? a.reduce((s, v) => s + v, 0) / a.length : null; };

    // ดัชนีความร้อน (รู้สึกเหมือน) จากอุณหภูมิและความชื้น — สูตร NOAA (Rothfusz)
    function heatIndex(tc, rh) {
        if (!num(tc) || !num(rh)) return null;
        const T = tc * 9 / 5 + 32;
        let hi = 0.5 * (T + 61 + (T - 68) * 1.2 + rh * 0.094);
        if ((hi + T) / 2 >= 80) {
            hi = -42.379 + 2.04901523 * T + 10.14333127 * rh - 0.22475541 * T * rh - 0.00683783 * T * T
                - 0.05481717 * rh * rh + 0.00122874 * T * T * rh + 0.00085282 * T * rh * rh - 0.00000199 * T * T * rh * rh;
            if (rh < 13 && T >= 80 && T <= 112) hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(T - 95)) / 17);
            else if (rh > 85 && T >= 80 && T <= 87) hi += ((rh - 85) / 10) * ((87 - T) / 5);
        }
        return (hi - 32) * 5 / 9;
    }

    // ---------- สถานะ ----------
    const state = {
        latest: [],           // แถวจาก /api/latest (ค่าเฉลี่ย 15 นาทีต่ออาคาร)
        latestState: API.enabled ? 'loading' : 'off',      // 'loading' | 'ok' | 'empty' | 'fail' | 'off'
        forecast: null,       // ผลจาก /api/forecast
        forecastState: API.enabled ? 'loading' : 'off',    // 'loading' | 'ok' | 'nodata' | 'fail' | 'off'
        station: ALL,         // 'all' หรือ nodeId
        selected: 0,
        mode: 'pm',           // 'pm' | 'temp'
    };

    // รายชื่อจุดตรวจวัดที่มีข้อมูล (จากผลพยากรณ์ + ค่าปัจจุบัน)
    function stations() {
        const map = new Map();
        const add = r => { if (r && r.nodeId && !map.has(r.nodeId)) map.set(r.nodeId, { nodeId: r.nodeId, th: r.locationTh || r.location || r.nodeId, en: r.location || r.locationTh || r.nodeId }); };
        (state.forecast ? state.forecast.devices : []).forEach(add);
        state.latest.forEach(add);
        return [...map.values()].sort((a, b) => a.nodeId.localeCompare(b.nodeId));
    }
    const stationName = s => (lang() === 'en' ? s.en : s.th);

    // ค่าเฉลี่ย 15 นาทีของจุดที่เลือก (ทุกจุด = เฉลี่ยข้ามอาคาร)
    function current() {
        const rows = state.station === ALL ? state.latest : state.latest.filter(r => r.nodeId === state.station);
        if (!rows.length) return null;
        const pick = k => avg(rows.map(r => r[k]));
        const times = rows.map(r => (r.time ? r.time.getTime() : null)).filter(num);
        return {
            pm25: pick('pm25'), pm10: pick('pm10'), pm1: pick('pm1'),
            temperature: pick('temperature'), humidity: pick('humidity'),
            time: times.length ? Math.max(...times) : null,
            online: new Set(rows.map(r => r.nodeId)).size,
        };
    }

    // ผลพยากรณ์ของจุดที่เลือก
    function devicesFor() {
        const list = state.forecast ? state.forecast.devices : [];
        return state.station === ALL ? list : list.filter(d => d.nodeId === state.station);
    }
    // รายชั่วโมง: Map<ms, {pm25, pm25Lo, ...}> (ทุกจุด = เฉลี่ยของทุกอาคารในชั่วโมงเดียวกัน)
    const KEYS = ['pm25', 'pm25Lo', 'pm25Hi', 'temperature', 'temperatureLo', 'temperatureHi', 'humidity', 'humidityLo', 'humidityHi'];
    function hourlySeries() {
        const byT = new Map();
        devicesFor().forEach(d => d.hourly.forEach(h => {
            const cur = byT.get(h.t) || [];
            cur.push(h);
            byT.set(h.t, cur);
        }));
        const out = new Map();
        byT.forEach((list, ms) => {
            const row = { t: ms };
            KEYS.forEach(k => { row[k] = avg(list.map(h => h[k])); });
            out.set(ms, row);
        });
        return out;
    }
    const hasForecast = () => state.forecastState === 'ok' && devicesFor().some(d => d.hourly.length);

    // ค่าที่ชั่วโมงหนึ่ง → { v, lo, hi }
    function valueAt(series, field, ms) {
        const h = series.get(ms);
        if (!h || !num(h[field])) return null;
        return { v: h[field], lo: h[field + 'Lo'], hi: h[field + 'Hi'] };
    }

    // วันที่จะแสดงในแท็บ: วันนี้ + วันถัดไปที่มีผลพยากรณ์ (เวลาไทย)
    function dayDates(series) {
        const set = new Set([todayBkk()]);
        devicesFor().forEach(d => d.daily.forEach(x => set.add(x.date)));
        series.forEach((_, ms) => set.add(bkkIso(ms).slice(0, 10)));
        return [...set].filter(d => d >= todayBkk()).sort().slice(0, FORECAST_CONFIG.days);
    }

    function rowsFor(series, date, isToday) {
        const n = FORECAST_CONFIG.slots;
        const out = [];
        const make = ms => {
            const pm = valueAt(series, 'pm25', ms), tp = valueAt(series, 'temperature', ms), hm = valueAt(series, 'humidity', ms);
            return { time: bkkIso(ms), ms, pm, temp: tp ? tp.v : null, hum: hm ? hm.v : null };
        };
        if (isToday) {
            const start = floorHour(Date.now());
            for (let k = 0; k < n; k++) out.push(make(start + k * HOUR));
            // ช่องแรก = ตอนนี้: ค่าเฉลี่ย 15 นาทีจากเครื่องวัด (ไม่ใช่ค่าพยากรณ์)
            const C = current();
            out[0] = { time: bkkIso(Date.now()), ms: Date.now(), isNow: true,
                pm: C && num(C.pm25) ? { v: C.pm25, measured: true } : null,
                temp: C ? C.temperature : null, hum: C ? C.humidity : null };
        } else {
            const start = isoToMs(`${date}T00:00`);
            for (let k = 0; k < n; k++) out.push(make(start + k * 3 * HOUR));
        }
        return out;
    }

    // สรุปทั้งวัน — อาคารเดียวใช้ค่าสรุปรายวันจากเซิร์ฟเวอร์ตรงๆ (ตรงกับ Discord) ส่วนที่เหลือคิดจากรายชั่วโมง
    function dayStats(series, date) {
        const hours = [];
        series.forEach((h, ms) => { if (bkkIso(ms).slice(0, 10) === date) hours.push(h); });
        hours.sort((a, b) => a.t - b.t);
        const pick = (field, cmp) => hours.filter(h => num(h[field])).reduce((a, b) => (!a || cmp(b[field], a[field]) ? b : a), null);
        const pmMax = pick('pm25', (a, b) => a > b), pmMin = pick('pm25', (a, b) => a < b);
        const temps = hours.map(h => h.temperature).filter(num);
        const heat = hours.map(h => heatIndex(h.temperature, h.humidity)).filter(num);
        const pmVals = hours.map(h => h.pm25).filter(num);
        const s = {
            date,
            pm: avg(pmVals), pmMax: pmMax ? pmMax.pm25 : null, pmMaxIso: pmMax ? bkkIso(pmMax.t) : null,
            pmMin: pmMin ? pmMin.pm25 : null, pmMinIso: pmMin ? bkkIso(pmMin.t) : null,
            over: pmVals.length ? pmVals.filter(v => v > 37.5).length : null,
            tMax: temps.length ? Math.max(...temps) : null, tMin: temps.length ? Math.min(...temps) : null,
            hum: avg(hours.map(h => h.humidity)), heatMax: heat.length ? Math.max(...heat) : null,
        };
        const devs = devicesFor();
        if (devs.length === 1) {
            const d = devs[0].daily.find(x => x.date === date);
            if (d) {
                if (num(d.pm25Mean)) s.pm = d.pm25Mean;
                if (num(d.pm25Max)) s.pmMax = d.pm25Max;
                if (num(d.temperatureMax)) s.tMax = d.temperatureMax;
                if (num(d.temperatureMin)) s.tMin = d.temperatureMin;
                if (num(d.humidityMean)) s.hum = d.humidityMean;
            }
        }
        return s;
    }

    // ---------- วาดหน้า ----------
    const header = () => `<div class="fc-head">
        <div class="section-badge">${t('badge')}</div>
        <h2 class="section-heading" id="forecastTitle">${t('title')}</h2>
        <p class="section-subtext">${t('sub')}</p>
    </div>`;
    const renderShell = inner => { root.innerHTML = header() + inner; };
    const renderMessage = (text, retry) => {
        renderShell(`<div class="fc-state${retry ? ' fc-error' : ''}" role="${retry ? 'alert' : 'status'}"><span>${text}</span>${retry ? `<button type="button" class="fc-retry">${t('retry')}</button>` : ''}</div>`);
        root.querySelector('.fc-retry')?.addEventListener('click', () => { renderMessage(t('loading')); refreshAll(); });
    };

    function smoothPath(pts, W) {
        if (!pts.length) return '';
        const all = [[0, pts[0][1]], ...pts, [W, pts[pts.length - 1][1]]];
        let d = `M${all[0][0]},${all[0][1].toFixed(1)}`;
        for (let i = 0; i < all.length - 1; i++) {
            const p0 = all[i - 1] || all[i], p1 = all[i], p2 = all[i + 1], p3 = all[i + 2] || p2;
            const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
            const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
            d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
        }
        return d;
    }

    function chartSvg(rows) {
        const W = 900, H = 240, top = 30, bottom = 205;
        const xs = i => ((i + 0.5) / rows.length) * W;
        if (state.mode === 'temp') {
            const temps = rows.map(r => r.temp).filter(num);
            if (temps.length < 2) return '';
            const min = Math.min(...temps), max = Math.max(...temps);
            const span = Math.max(max - min, 4), mid = (max + min) / 2;
            const y = v => 60 + (1 - (v - (mid - span / 2)) / span) * (bottom - 60);
            const pts = rows.map((r, i) => (num(r.temp) ? [xs(i), y(r.temp)] : null)).filter(Boolean);
            const d = smoothPath(pts, W);
            return `<svg class="fc-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${t('modeTemp')}">
                <path class="fc-area" d="${d} L${W},${H} L0,${H} Z"/><path class="fc-line" d="${d}"/></svg>`;
        }
        // โหมด PM2.5: เส้นพยากรณ์ + ช่วงความเชื่อมั่น 80% + เส้นเกณฑ์
        const pms = rows.map(r => r.pm);
        const highs = pms.map(p => (p ? (num(p.hi) ? p.hi : p.v) : null)).filter(num);
        if (highs.length < 2) return '';
        const maxV = Math.max(40, ...highs) * 1.08;
        const y = v => bottom - (v / maxV) * (bottom - top);
        const pts = pms.map((p, i) => (p && num(p.v) ? [xs(i), y(p.v)] : null)).filter(Boolean);
        const d = smoothPath(pts, W);
        const bandIdx = pms.map((p, i) => (p && num(p.lo) && num(p.hi) ? i : -1)).filter(i => i >= 0);
        let band = '';
        if (bandIdx.length >= 2) {
            const hi = bandIdx.map(i => [xs(i), y(pms[i].hi)]);
            const lo = bandIdx.map(i => [xs(i), y(Math.max(0, pms[i].lo))]).reverse();
            band = `<path class="fc-band" d="M${hi.map(p => p.map(n => n.toFixed(1)).join(',')).join(' L')} L${lo.map(p => p.map(n => n.toFixed(1)).join(',')).join(' L')} Z"/>`;
        }
        const guides = [15, 25, 37.5, 75].filter(v => v < maxV).map(v =>
            `<line class="fc-guide${v === 37.5 ? ' is-watch' : ''}" x1="0" x2="${W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" style="stroke:${pmColor(v - 0.1)}"/>`).join('');
        const dots = pms.map((p, i) => (p && num(p.v)
            ? `<circle class="fc-pmdot${p.measured ? ' is-measured' : ''}" cx="${xs(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="5" style="fill:${pmColor(p.v)}"/>` : '')).join('');
        return `<svg class="fc-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${t('modePm')}">
            ${guides}${band}<path class="fc-line is-pm" d="${d}"/>${dots}</svg>`;
    }

    function methodNote() {
        if (state.forecastState === 'loading') return t('mWait');
        if (state.forecastState === 'nodata') return t('mCollect');
        if (state.forecastState === 'fail') return t('mFail');
        const devs = devicesFor();
        if (!devs.some(d => d.hourly.length)) return t('mNoStation');
        const gen = devs.map(d => d.generatedAt).filter(num);
        const train = devs.map(d => d.trainHours).filter(num);
        const days = train.length ? Math.max(1, Math.round(Math.min(...train) / 24)) : null;
        return t('mProphet')(days, gen.length ? whenLabel(Math.max(...gen)) : null);
    }

    function render() {
        if (!API.enabled) { renderMessage(t('apiOff')); return; }
        const anyData = state.latest.length || hasForecastAny();
        if (!anyData) {
            if (state.latestState === 'loading' || state.forecastState === 'loading') renderMessage(t('loading'));
            else if (state.latestState === 'fail' && state.forecastState === 'fail') renderMessage(t('error'), true);
            else if (state.forecastState === 'nodata') renderMessage(`${t('noLiveText')}<br>${t('mCollect')}`);
            else renderMessage(t('noLiveText'));
            return;
        }
        const keep = {
            hours: root.querySelector('.fc-scroll')?.scrollLeft || 0,
            tabs: root.querySelector('.fc-tabs')?.scrollLeft || 0,
            focus: root.contains(document.activeElement)
                ? (document.activeElement.dataset.day !== undefined ? `.fc-tab[data-day="${document.activeElement.dataset.day}"]`
                    : document.activeElement.dataset.mode ? `.fc-mode [data-mode="${document.activeElement.dataset.mode}"]`
                        : document.activeElement.dataset.station ? `[data-station="${document.activeElement.dataset.station}"]` : null)
                : null,
        };
        draw();
        const sc = root.querySelector('.fc-scroll'); if (sc) sc.scrollLeft = keep.hours;
        const tb = root.querySelector('.fc-tabs'); if (tb) tb.scrollLeft = keep.tabs;
        if (keep.focus) root.querySelector(keep.focus)?.focus({ preventScroll: true });
    }
    const hasForecastAny = () => state.forecastState === 'ok' && state.forecast && state.forecast.devices.some(d => d.hourly.length);

    function draw() {
        const list = stations();
        if (state.station !== ALL && !list.some(s => s.nodeId === state.station)) state.station = ALL;
        const series = hourlySeries();
        const dates = hasForecast() ? dayDates(series) : [todayBkk()];
        if (state.selected >= dates.length) state.selected = 0;
        const sel = state.selected;
        const date = dates[sel];
        const isToday = date === todayBkk();
        const C = current();
        const ds = dayStats(series, date);
        const rows = rowsFor(series, date, isToday);

        const pmNow = isToday ? (C && num(C.pm25) ? C.pm25 : null) : ds.pm;
        const lvl = num(pmNow) ? pmLevel(pmNow) : null;
        const hourNow = hourOf(bkkIso(Date.now()));
        const night = isToday && (hourNow < 6 || hourNow >= 18);

        const stationBar = list.length > 1 ? `<div class="fc-mode fc-stations" role="group" aria-label="${t('station')}">
            <button type="button" data-station="${ALL}" aria-pressed="${state.station === ALL}">${t('allStations')}</button>
            ${list.map(s => `<button type="button" data-station="${esc(s.nodeId)}" aria-pressed="${state.station === s.nodeId}">${esc(stationName(s))}</button>`).join('')}
        </div>` : '';

        const tabs = dates.map((d, i) => {
            const s = dayStats(series, d);
            const today = d === todayBkk();
            const tMax = today && C && num(C.temperature) ? Math.max(C.temperature, num(s.tMax) ? s.tMax : -99) : s.tMax;
            const pmMax = today && C && num(C.pm25) ? Math.max(C.pm25, num(s.pmMax) ? s.pmMax : -1) : s.pmMax;
            const pmChip = num(pmMax) ? `<span class="fc-tab-pm" style="--pm:${pmColor(pmMax)}" title="${t('pmMax')}"><i></i>${r0(pmMax)}</span>` : '';
            return `<button type="button" class="fc-tab${i === sel ? ' active' : ''}" data-day="${i}" aria-pressed="${i === sel}">
                <span class="fc-tab-day">${dayName(d, i)}</span>
                <span class="fc-tab-temp">${r0(tMax)}<sup>°</sup></span>
                ${pmChip}
            </button>`;
        }).join('');

        const tile = (key, label, value, note) => `<div class="fc-tile">
            <span class="fc-tile-label">${tileIcon(key)}${label}</span>
            <span class="fc-tile-value">${value}</span>${note ? `<small>${note}</small>` : ''}
        </div>`;
        const total = state.station === ALL ? NODE_COUNT : 1;
        let tiles;
        if (isToday) {
            const feels = C ? heatIndex(C.temperature, C.humidity) : null;
            tiles = [
                tile('temp', t('temp'), C && num(C.temperature) ? `${r1(C.temperature)}°C` : '--', num(feels) ? `${t('feels')} ${r0(feels)}°` : ''),
                tile('humidity', t('humidity'), C && num(C.humidity) ? `${Math.round(C.humidity)}%` : '--'),
                tile('pm10', t('pm10'), C && num(C.pm10) ? `${r1(C.pm10)} µg/m³` : '--'),
                tile('pm1', t('pm1'), C && num(C.pm1) ? `${r1(C.pm1)} µg/m³` : '--'),
                // PM2.5 พยากรณ์ชั่วโมงถัดไป (จาก /api/forecast)
                (() => { const nx = valueAt(series, 'pm25', floorHour(Date.now()) + HOUR);
                    return tile('clock', t('nextHour'), nx ? `PM2.5 ${r1(nx.v)}` : '--', nx ? hourLabel(bkkIso(floorHour(Date.now()) + HOUR)) : ''); })(),
                tile('online', t('online'), `${C ? C.online : 0}/${total}`, C && num(C.time) ? `${t('updated')} ${whenLabel(C.time)}` : ''),
            ];
        } else {
            tiles = [
                tile('temp', t('tempRange'), num(ds.tMax) ? `${r0(ds.tMax)}° / ${r0(ds.tMin)}°` : '--'),
                tile('humidity', t('humAvg'), num(ds.hum) ? `${Math.round(ds.hum)}%` : '--'),
                tile('heat', t('heatMax'), num(ds.heatMax) ? `${r0(ds.heatMax)}°C` : '--'),
                tile('up', t('pmMax'), num(ds.pmMax) ? `${r1(ds.pmMax)} µg/m³` : '--', ds.pmMaxIso ? `${t('peakAt')} ${hourLabel(ds.pmMaxIso)}` : ''),
                tile('down', t('pmMin'), num(ds.pmMin) ? `${r1(ds.pmMin)} µg/m³` : '--', ds.pmMinIso ? `${t('peakAt')} ${hourLabel(ds.pmMinIso)}` : ''),
                tile('alert', t('over'), num(ds.over) ? `${ds.over} ${t('hoursUnit')}` : '--'),
            ];
        }

        const sourceChip = isToday
            ? `<span class="fc-src${C ? ' is-live' : ''}"><i></i>${C ? t('sensor') : t('noLive')}</span>`
            : `<span class="fc-src"><i></i>${t('forecastChip')}</span>`;
        const descLine = isToday
            ? (C && num(C.time) ? t('measuredAt')(whenLabel(C.time)) : C ? t('sensor') : t('noLiveText'))
            : t('avgDay');
        const currentCard = `<article class="fc-now" style="--aqi:${lvl === null ? '#64748b' : PM_COLORS[lvl]}">
            <div class="fc-photo${night ? ' is-night' : ''}">
                <div class="fc-photo-top">${sourceChip}<span class="fc-clock">${isToday ? clockLabel() : esc(dateLabel(date))}</span></div>
                <div class="fc-photo-bottom">
                    <div class="fc-big-wrap">
                        <span class="fc-big-label">PM2.5</span>
                        <span class="fc-big">${r1(pmNow)}</span>
                        <span class="fc-big-unit">µg/m³</span>
                    </div>
                    <div class="fc-desc">
                        <strong class="fc-level">${lvl === null ? '--' : t('levels')[lvl]}</strong>
                        <span>${lvl === null ? '' : t('advice')[lvl]}</span>
                        <span class="fc-sky-text">${esc(descLine)}</span>
                    </div>
                </div>
            </div>
            <div class="fc-tiles">${tiles.join('')}</div>
        </article>`;

        const big = r => (state.mode === 'pm'
            ? `<span class="fc-hour-main" style="--pm:${r.pm ? pmColor(r.pm.v) : '#94a3b8'}">${r.pm ? r0(r.pm.v) : '--'}</span>`
            : `<span class="fc-hour-main is-temp">${r0(r.temp)}°</span>`);
        const hum = r => `${num(r.hum) ? Math.round(r.hum) : '--'}%`;
        const small = r => (state.mode === 'pm'
            ? `<span class="fc-hour-sub">${r0(r.temp)}° · ${hum(r)}</span>`
            : `<span class="fc-hour-sub">${r.pm ? `<i style="background:${pmColor(r.pm.v)}"></i>${r0(r.pm.v)}` : '--'} · ${hum(r)}</span>`);
        const cards = rows.map(r => `<div class="fc-hour${r.isNow ? ' is-now' : ''}">
            <span class="fc-hour-time">${r.isNow ? t('now') : hourLabel(r.time)}</span>
            ${big(r)}
            ${small(r)}
        </div>`).join('');

        const hourly = `<article class="fc-hourly">
            <div class="fc-hourly-head">
                <h3>${isToday ? t('hourly') : `${t('hourlyDay')} · ${esc(dateLabel(date))}`}</h3>
                <div class="fc-mode" role="group" aria-label="${t('hourly')}">
                    <button type="button" data-mode="pm" aria-pressed="${state.mode === 'pm'}">${t('modePm')}</button>
                    <button type="button" data-mode="temp" aria-pressed="${state.mode === 'temp'}">${t('modeTemp')}</button>
                </div>
            </div>
            <div class="fc-scroll">
                <div class="fc-track" style="--fc-cols:${rows.length}">
                    <div class="fc-chart-box">
                        ${chartSvg(rows)}
                        ${state.mode === 'pm' && hasForecast() ? `<span class="fc-chart-legend"><i class="fc-legend-band"></i>${t('band')}<i class="fc-legend-watch"></i>${t('watch')}</span>` : ''}
                    </div>
                    <div class="fc-hours">${cards}</div>
                </div>
            </div>
            <p class="fc-method">${esc(methodNote())}</p>
        </article>`;

        renderShell(`${stationBar}<div class="fc-tabs" role="group" aria-label="${t('badge')}">${tabs}</div>
            <div class="fc-grid">${currentCard}${hourly}</div>
            <p class="fc-source">${t('sources')}</p>`);

        root.querySelectorAll('.fc-tab').forEach(b => b.addEventListener('click', () => {
            state.selected = +b.dataset.day;
            const sc = root.querySelector('.fc-scroll'); if (sc) sc.scrollLeft = 0;
            render();
        }));
        root.querySelectorAll('.fc-mode [data-mode]').forEach(b => b.addEventListener('click', () => {
            state.mode = b.dataset.mode;
            render();
        }));
        root.querySelectorAll('[data-station]').forEach(b => b.addEventListener('click', () => {
            state.station = b.dataset.station;
            render();
        }));
    }

    // ---------- รอบการดึงข้อมูล ----------
    async function refreshForecast() {
        if (!API.enabled || typeof API.forecast !== 'function') { state.forecastState = 'off'; return; }
        try {
            const fc = await API.forecast();
            if (fc && fc.devices.length) { state.forecast = fc; state.forecastState = 'ok'; }
            else { state.forecast = null; state.forecastState = 'nodata'; }
        } catch (err) {
            console.warn('[forecast] /api/forecast:', err.message || err);
            // เรียกไม่ได้ → ไม่คำนวณเอง (จะได้ไม่มีตัวเลขสองชุด) แต่คงผลรอบก่อนไว้ถ้ามี
            if (!state.forecast) state.forecastState = 'fail';
        }
        render();
    }

    async function refreshLatest() {
        if (!API.enabled) { state.latestState = 'off'; return; }
        try {
            state.latest = await API.latest();
            state.latestState = state.latest.length ? 'ok' : 'empty';
        } catch (err) {
            console.warn('[forecast] /api/latest:', err.message || err);
            state.latest = [];
            state.latestState = 'fail';
        }
        render();
    }

    function refreshAll() {
        refreshLatest();
        refreshForecast();
    }

    render();
    refreshAll();
    setInterval(refreshForecast, FORECAST_CONFIG.forecastMinutes * 60000);
    setInterval(refreshLatest, FORECAST_CONFIG.latestSeconds * 1000);
    // นาฬิกาและชั่วโมงปัจจุบัน
    setInterval(() => { if (state.selected === 0) render(); }, 60000);
    document.addEventListener('pkru:langchange', render);
})();
