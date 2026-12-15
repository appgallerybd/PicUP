(() => {
  "use strict";
  const C = window.APP_CONFIG, $ = id => document.getElementById(id);
  const bn = n => String(n).replace(/\d/g, d => "০১২৩৪৫৬৭৮৯"[d]);
  const rnd = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let items = [], busy = false;

  const DATA = window.MOSQUE_DATA || [];
  const uSel = $("union"), mSel = $("mosque");
  const opt = (v, t) => { const o = document.createElement("option"); o.value = v; o.textContent = t || v; return o; };
  DATA.forEach(g => uSel.appendChild(opt(g.union)));
  function fillMosques(u, keep) {
    mSel.innerHTML = "";
    const g = DATA.find(x => x.union === u);
    if (!g) { mSel.appendChild(opt("", "আপনার মসজিদ নির্বাচন করুন")); mSel.disabled = true; return; }
    mSel.appendChild(opt("", "আপনার মসজিদ নির্বাচন করুন"));
    g.mosques.forEach(m => mSel.appendChild(opt(m)));
    mSel.disabled = false;
    if (keep && g.mosques.indexOf(keep) > -1) mSel.value = keep;
  }
  uSel.addEventListener("change", () => { fillMosques(uSel.value); err(""); });
  try {
    $("name").value = localStorage.getItem("up_name") || "";
    const su = localStorage.getItem("up_union") || "";
    if (su && DATA.some(g => g.union === su)) { uSel.value = su; fillMosques(su, localStorage.getItem("up_mosque") || ""); }
  } catch (e) {}

  const isImg = f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(f.name);
  const err = m => { $("err").textContent = m || ""; };

  function addFiles(list) {
    err("");
    let skipped = 0;
    for (const f of list) {
      if (!isImg(f)) { skipped++; continue; }
      if (items.length >= C.MAX_FILES) { err(`একবারে সর্বোচ্চ ${bn(C.MAX_FILES)}টি ছবি পাঠানো যাবে।`); break; }
      items.push({ id: rnd(), file: f, url: URL.createObjectURL(f), status: "wait", payload: null });
    }
    if (skipped) err("শুধু ছবির ফাইল বাছাই করা যাবে।");
    render();
  }

  function render() {
    const g = $("grid"); g.innerHTML = "";
    items.forEach(it => {
      const d = document.createElement("div"); d.className = "thumb " + it.status;
      const im = document.createElement("img"); im.alt = ""; im.src = it.url; im.onerror = () => im.remove();
      d.appendChild(im);
      if (!busy && it.status !== "done") {
        const x = document.createElement("button"); x.type = "button"; x.className = "x"; x.textContent = "×"; x.setAttribute("aria-label", "সরান");
        x.onclick = () => { URL.revokeObjectURL(it.url); items = items.filter(i => i !== it); render(); };
        d.appendChild(x);
      }
      const s = document.createElement("span"); s.className = "st"; d.appendChild(s);
      g.appendChild(d);
    });
    const failed = items.some(i => i.status === "fail");
    $("meta").textContent = items.length ? `${bn(items.length)}টি ছবি বাছাই করা হয়েছে` : "";
    const btn = $("send"), wasOff = btn.disabled;
    btn.disabled = busy || !items.length;
    btn.classList.toggle("busy", busy);
    $("sendLabel").textContent = busy ? "আপলোড হচ্ছে…" : failed ? "আবার চেষ্টা করুন" : "আপলোড করুন";
    if (wasOff && !btn.disabled) { btn.classList.remove("rv"); void btn.offsetWidth; btn.classList.add("rv"); }
  }

  // ছবি ছোট (কম্প্রেস) করা: দ্রুত আপলোড + কম স্টোরেজ
  async function toBitmap(file) {
    if (window.createImageBitmap) { try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch (e) {} }
    return await new Promise((res, rej) => {
      const im = new Image(), u = URL.createObjectURL(file);
      im.onload = () => { URL.revokeObjectURL(u); res(im); };
      im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("decode")); };
      im.src = u;
    });
  }
  const readB64 = blob => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1]);
    r.onerror = () => rej(new Error("read"));
    r.readAsDataURL(blob);
  });
  async function prepare(it) {
    if (it.payload) return it.payload;
    try {
      const bmp = await toBitmap(it.file);
      const w0 = bmp.width, h0 = bmp.height, k = Math.min(1, C.MAX_DIMENSION / Math.max(w0, h0));
      const cv = document.createElement("canvas");
      cv.width = Math.round(w0 * k); cv.height = Math.round(h0 * k);
      const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bmp, 0, 0, cv.width, cv.height);
      const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", C.QUALITY));
      if (!blob) throw new Error("blob");
      it.payload = { mimeType: "image/jpeg", data: await readB64(blob) };
    } catch (e) {
      if (it.file.size > 8 * 1024 * 1024) throw new Error("big");
      it.payload = { mimeType: it.file.type || "image/jpeg", data: await readB64(it.file) };
    }
    return it.payload;
  }

  async function uploadOne(it, f) {
    const p = await prepare(it);
    const body = JSON.stringify({ uid: it.id, name: f.name, union: f.union, mosque: f.mosque, mimeType: p.mimeType, data: p.data });
    let last;
    for (let a = 0; a < 3; a++) {
      try {
        const res = await fetch(C.SCRIPT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body, redirect: "follow" });
        const j = await res.json();
        if (j && j.ok) return;
        last = new Error((j && j.error) || "server");
      } catch (e) { last = e; }
      await new Promise(r => setTimeout(r, 1200 * (a + 1)));
    }
    throw last;
  }

  function prog(done, total, cur) {
    $("barFill").style.width = Math.min(100, ((done + (cur ? 0.5 : 0)) / total) * 100) + "%";
    $("progText").textContent = `${bn(done)} / ${bn(total)} টি ছবি আপলোড হয়েছে`;
  }

  async function send() {
    if (busy) return;
    const f = { union: uSel.value, mosque: mSel.value, name: $("name").value.trim() };
    if (!f.union) { err("অনুগ্রহ করে ইউনিয়ন বেছে নিন।"); uSel.focus(); return; }
    if (!f.mosque) { err("অনুগ্রহ করে মসজিদ বেছে নিন।"); mSel.focus(); return; }
    if (f.name.length < 2) { err("অনুগ্রহ করে আপনার নাম লিখুন।"); $("name").focus(); return; }
    if (!items.length) { err("আগে ছবি বাছাই করুন।"); return; }
    if (!C.SCRIPT_URL || C.SCRIPT_URL.indexOf("PASTE") === 0) { err("সেটআপ সম্পূর্ণ হয়নি: config.js ফাইলে SCRIPT_URL বসানো হয়নি।"); return; }
    try { localStorage.setItem("up_name", f.name); localStorage.setItem("up_union", f.union); localStorage.setItem("up_mosque", f.mosque); } catch (e) {}
    err(""); busy = true; $("progress").hidden = false;
    const total = items.length; let done = items.filter(i => i.status === "done").length;
    for (const it of items.filter(i => i.status !== "done")) {
      it.status = "up"; render(); prog(done, total, true);
      try { await uploadOne(it, f); it.status = "done"; done++; }
      catch (e) { it.status = "fail"; }
      render(); prog(done, total, false);
    }
    busy = false; render();
    if (items.every(i => i.status === "done")) {
      $("formView").hidden = true; $("doneView").hidden = false;
      $("doneText").textContent = `আপনার ${bn(total)}টি ছবি সফলভাবে জমা হয়েছে। ধন্যবাদ!`;
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      err("কিছু ছবি আপলোড হয়নি। ইন্টারনেট ঠিক আছে কিনা দেখে “আবার চেষ্টা করুন” চাপুন।");
    }
  }

  $("file").addEventListener("change", e => { addFiles(Array.from(e.target.files)); e.target.value = ""; });
  $("send").addEventListener("click", send);
  $("again").addEventListener("click", () => {
    items.forEach(i => URL.revokeObjectURL(i.url)); items = [];
    $("progress").hidden = true; $("barFill").style.width = "0"; err("");
    $("doneView").hidden = true; $("formView").hidden = false; render();
  });
  const dz = $("drop");
  ["dragenter", "dragover"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove("over"); }));
  dz.addEventListener("drop", e => addFiles(Array.from(e.dataTransfer.files)));
  window.addEventListener("beforeunload", e => { if (busy) { e.preventDefault(); e.returnValue = ""; } });
  // নির্দেশিকা পপ-আপ
  const modal = $("guide"), hb = $("helpBtn");
  const openG = () => { modal.hidden = false; document.body.classList.add("lock"); $("closeG").focus(); };
  const closeG = () => { modal.hidden = true; document.body.classList.remove("lock"); hb.focus(); };
  hb.addEventListener("click", openG);
  $("closeG").addEventListener("click", closeG);
  modal.addEventListener("click", e => { if (e.target === modal) closeG(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !modal.hidden) closeG(); });
  render();
})();
