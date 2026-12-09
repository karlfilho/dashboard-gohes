"use strict";
/* Painel GO/HES — site estático. Lê data.json (gerado por build.py): só números agregados, nenhum nome. */

const BRT = "America/Sao_Paulo";
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const MES3 = MESES.map((m) => m.slice(0, 3));
const PER = { M: "Manhã", T: "Tarde", N: "Noite" };
const WD = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const REFRESH_MS = 10 * 60 * 1000;

const $ = (id) => document.getElementById(id);
const state = { data: null, mesId: null };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hojeISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: BRT }).format(new Date());
const mesHoje = () => hojeISO().slice(0, 7);
const nomeMes = (id) => `${MESES[+id.slice(5) - 1]}/${id.slice(0, 4)}`;
const curtoMes = (id) => `${MES3[+id.slice(5) - 1]}/${id.slice(2, 4)}`;
const pct = (v, casas = 1) => (v == null ? "—" : (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }) + "%");
const num = (v) => (v == null ? "—" : v.toLocaleString("pt-BR"));
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const somaMes = (id, n) => { let [a, m] = id.split("-").map(Number); m += n; while (m > 12) { m -= 12; a++; } while (m < 1) { m += 12; a--; } return `${a}-${String(m).padStart(2, "0")}`; };

const atende = (v, meta) => (v == null || !meta ? null : meta.op === "<" ? v < meta.valor : v > meta.valor);
const txtMeta = (meta) => (meta ? `meta ${meta.op === "<" ? "<" : ">"} ${pct(meta.valor, 0)}` : "sem meta");

const relMeses = () => state.data.relatorio;
const relAtual = () => relMeses().find((m) => m.id === state.mesId);
// mês de referência: o mais recente com taxas (um mês só "Parcial" não traz partos)
const ultimoCompleto = () => [...relMeses()].reverse().find((m) => m.situacao !== "Parcial") ?? relMeses().at(-1);

/* ── alertas ── */
function alertas() {
  const d = state.data, out = [], ref = ultimoCompleto();
  if (ref) for (const t of d.indicadores.taxas) {
    const v = ref.v[t.campo];
    if (atende(v, t.meta) === false)
      out.push({ nivel: "mal", tit: `${t.nome}: ${pct(v)}`, txt: `${txtMeta(t.meta)} · ${nomeMes(ref.id)}` });
  }
  // relatório mensal faltando entre o primeiro lançado e o mês passado
  const ids = new Set(relMeses().map((m) => m.id));
  if (relMeses().length) {
    for (let m = relMeses()[0].id; m < mesHoje(); m = somaMes(m, 1))
      // o mês passado só cobra depois do dia 10 (prazo de fechamento do relatório)
      if (!ids.has(m) && (m !== somaMes(mesHoje(), -1) || +hojeISO().slice(8) > 10))
        out.push({ nivel: "atn", tit: `Relatório de ${nomeMes(m).toLowerCase()} não lançado`, txt: "Indicadores do mês indisponíveis." });
  }
  // períodos críticos no CO: mês corrente e próximo
  const e = d.escala;
  for (const mid of [mesHoje(), somaMes(mesHoje(), 1)]) {
    const fut = e.proximos_criticos.filter((p) => p.data.startsWith(mid));
    if (fut.length) {
      const dias = new Set(fut.map((p) => p.data)).size;
      out.push({ nivel: "atn", tit: `${plural(fut.length, "período crítico", "períodos críticos")} no CO em ${MESES[+mid.slice(5) - 1].toLowerCase()}`,
        txt: `${plural(dias, "dia", "dias")} com menos de ${e.minimo_co} plantonistas escalados, a partir de hoje.` });
    }
  }
  // cobertura abaixo da meta (se houver meta)
  if (d.meta_cobertura != null) {
    const m = e.meses.find((x) => x.id === mesHoje());
    if (m) for (const s of e.setores) {
      const x = m.setores[s.id];
      if (x && x.cobertos / x.total < d.meta_cobertura)
        out.push({ nivel: "mal", tit: `Cobertura ${s.nome}: ${pct(x.cobertos / x.total, 0)}`, txt: `meta ≥ ${pct(d.meta_cobertura, 0)} · ${nomeMes(m.id)}` });
    }
  }
  return out;
}

function desenharAlertas(lista) {
  $("listaAlertas").innerHTML = lista.length
    ? lista.map((a, i) => `<div class="alerta-item ${a.nivel === "atn" ? "atn" : ""}" style="--i:${i}">
        <span class="ic" aria-hidden="true">${a.nivel === "atn" ? "!" : "✕"}</span>
        <div><b>${esc(a.tit)}</b><p>${esc(a.txt)}</p></div></div>`).join("")
    : `<div class="sem-alerta">Nenhuma meta descumprida e nenhum período crítico à frente. 🎉</div>`;
}

/* ── KPIs do topo ── */
function desenharKpis(lista) {
  const d = state.data, ref = ultimoCompleto();
  const comMeta = d.indicadores.taxas.filter((t) => t.meta && ref?.v[t.campo] != null);
  const ok = comMeta.filter((t) => atende(ref.v[t.campo], t.meta)).length;
  const coAtual = d.escala.meses.find((m) => m.id === mesHoje())?.setores.CO;
  const prox30 = d.escala.proximos_criticos.filter((p) => p.data <= somaMes(mesHoje(), 1) + "-31").length;
  const k = [
    { v: num(ref?.v["Total de partos"]), l: `Partos · ${ref ? curtoMes(ref.id) : ""}` },
    { v: comMeta.length ? `${ok}/${comMeta.length}` : "—", l: "Metas cumpridas", c: ok < comMeta.length ? "alerta" : "" },
    { v: coAtual ? pct(coAtual.cobertos / coAtual.total, 0) : "—", l: `Cobertura CO · ${curtoMes(mesHoje())}` },
    { v: prox30, l: "Períodos críticos à frente", c: prox30 ? "atencao" : "" },
  ];
  $("kpis").innerHTML = k.map((x) => `<div class="kpi ${x.c || ""}"><div class="v">${x.v}</div><div class="l">${esc(x.l)}</div></div>`).join("");
  $("mesTitulo").textContent = ref ? `· ${nomeMes(ref.id)}` : "";
}

/* ── cartões de taxa ── */
function sparkline(t) {
  const pts = relMeses().map((m) => ({ id: m.id, v: m.v[t.campo] })).filter((p) => p.v != null);
  if (pts.length < 1) return "";
  const W = 200, H = 40, vals = pts.map((p) => p.v).concat(t.meta ? [t.meta.valor] : []);
  const lo = Math.max(0, Math.min(...vals) - .05), hi = Math.min(1, Math.max(...vals) + .05) || 1;
  const x = (i) => (pts.length === 1 ? W / 2 : (i / (pts.length - 1)) * W);
  const y = (v) => H - ((v - lo) / (hi - lo || 1)) * H;
  let s = `<svg viewBox="-4 -4 ${W + 8} ${H + 8}" preserveAspectRatio="none" aria-hidden="true">`;
  if (t.meta) s += `<line x1="0" x2="${W}" y1="${y(t.meta.valor)}" y2="${y(t.meta.valor)}" stroke="#6E8C55" stroke-dasharray="4 3" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
  if (pts.length > 1) s += `<polyline fill="none" stroke="#5E81AC" stroke-width="2" vector-effect="non-scaling-stroke" points="${pts.map((p, i) => `${x(i)},${y(p.v)}`).join(" ")}"/>`;
  pts.forEach((p, i) => {
    const cor = atende(p.v, t.meta) === false ? "#BF616A" : "#5E81AC", sel = p.id === state.mesId;
    s += `<circle cx="${x(i)}" cy="${y(p.v)}" r="${sel ? 4 : 2.6}" fill="${sel ? cor : "#fff"}" stroke="${cor}" stroke-width="1.6" vector-effect="non-scaling-stroke" data-dica="${curtoMes(p.id)}: ${pct(p.v)}"/>`;
  });
  return s + "</svg>";
}

function desenharCards() {
  const m = relAtual(), i0 = relMeses().indexOf(m);
  const ant = relMeses().slice(0, i0).reverse().find((x) => x.situacao !== "Parcial");
  $("cards").innerHTML = state.data.indicadores.taxas.map((t, i) => {
    const v = m.v[t.campo], a = atende(v, t.meta);
    const cls = v == null ? "neutro" : a === false ? "mal" : a ? "ok" : "neutro";
    const selo = v == null ? "sem dado" : t.meta ? (a ? "✓ " : "✕ ") + txtMeta(t.meta) : "sem meta";
    let delta = "";
    if (v != null && ant?.v[t.campo] != null) {
      const dpp = (v - ant.v[t.campo]) * 100;
      delta = `${dpp > 0 ? "▲" : dpp < 0 ? "▼" : "="} ${Math.abs(dpp).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} p.p. vs ${curtoMes(ant.id)}`;
    }
    return `<div class="card ${cls}" style="--i:${i}">
      <div class="nome">${esc(t.nome)}</div>
      <div class="linha"><span class="valor">${v == null ? '<span class="sd">sem dado</span>' : pct(v)}</span><span class="selo">${esc(selo)}</span></div>
      <div class="var">${delta}</div>${sparkline(t)}</div>`;
  }).join("");
  $("assistSub").textContent = `Relatório mensal do Serviço de GO${m.situacao === "Parcial" ? " — mês com relatório parcial (só alguns itens recebidos)" : ""}. Metas do próprio relatório.`;
}

/* ── volumes ── */
function desenharVolumes() {
  const ms = relMeses();
  const th = ms.map((m) => `<th class="${m.id === state.mesId ? "atual" : ""}">${curtoMes(m.id)}${m.situacao === "Parcial" ? "<small>parcial</small>" : ""}</th>`).join("");
  const linhas = state.data.indicadores.volumes.map((t) =>
    `<tr><td>${esc(t.nome)}</td>${ms.map((m) => `<td class="${m.id === state.mesId ? "atual" : ""} ${m.v[t.campo] == null ? "nd" : ""}">${num(m.v[t.campo])}</td>`).join("")}</tr>`).join("");
  $("volumes").innerHTML = `<thead><tr><th>Indicador</th>${th}</tr></thead><tbody>${linhas}</tbody>`;
}

/* ── cobertura ── */
function desenharCobertura() {
  const e = state.data.escala, hoje = mesHoje(), meta = state.data.meta_cobertura;
  const th = e.meses.map((m) => `<th class="${m.id === hoje ? "atual" : m.id > somaMes(hoje, 1) ? "futuro" : ""}">${curtoMes(m.id)}${m.id === hoje ? "<small>mês atual</small>" : m.id > somaMes(hoje, 1) ? "<small>em montagem</small>" : ""}</th>`).join("");
  const linhas = e.setores.map((s) => `<tr><td>${esc(s.nome)}</td>${e.meses.map((m) => {
    const x = m.setores[s.id];
    const cl = m.id === hoje ? "atual" : m.id > somaMes(hoje, 1) ? "futuro" : "";
    if (!x || !x.total) return `<td class="${cl} nd">—</td>`;
    const p = x.cobertos / x.total, lim = meta ?? .9;
    const nivel = p < lim - .15 ? "muito-baixa" : p < lim ? "baixa" : "";
    const dica = `${x.cobertos} de ${x.total} turnos cobertos${x.vagas ? ` · ${x.vagas} em aberto` : ""}${x.reservas ? ` · ${x.reservas} reservados` : ""}`;
    return `<td class="${cl} ${nivel}" data-dica="${esc(dica)}"><span class="c">${pct(p, 0)}<span class="b"><i style="width:${(p * 100).toFixed(1)}%"></i></span></span></td>`;
  }).join("")}</tr>`).join("");
  $("cobertura").innerHTML = `<thead><tr><th>Setor</th>${th}</tr></thead><tbody>${linhas}</tbody>`;
}

/* ── períodos críticos ── */
function desenharCriticos() {
  const e = state.data.escala, hoje = mesHoje(), max = Math.max(1, ...e.meses.map((m) => m.criticos));
  $("critSub").textContent = `Período (Manhã, Tarde ou Noite) com menos de ${e.minimo_co} plantonistas escalados. Meses listrados ainda estão com a escala em montagem.`;
  $("barrasCrit").setAttribute("aria-label", e.meses.map((m) => `${nomeMes(m.id)}: ${m.criticos}`).join("; "));
  $("barrasCrit").innerHTML = e.meses.map((m) => {
    const cl = [m.criticos ? "" : "zero", m.id === hoje ? "atual" : "", m.id > somaMes(hoje, 1) ? "futuro" : ""].join(" ");
    return `<div class="barra ${cl}" data-dica="${esc(`${nomeMes(m.id)}: ${plural(m.criticos, "período", "períodos")} em ${plural(m.dias_criticos, "dia", "dias")}`)}">
      <span class="n">${m.criticos}</span><span class="col" style="height:${(m.criticos / max) * 150}px"></span><span class="m">${curtoMes(m.id)}</span></div>`;
  }).join("");
  const lim = somaMes(hoje, 2), prox = e.proximos_criticos.filter((p) => p.data < lim), resto = e.proximos_criticos.length - prox.length;
  $("listaCrit").innerHTML = (prox.length
    ? prox.map((p) => {
        const [a, mm, dd] = p.data.split("-").map(Number);
        return `<div class="pc"><span class="d">${String(dd).padStart(2, "0")}/${String(mm).padStart(2, "0")} ${WD[new Date(a, mm - 1, dd).getDay()]}</span>
          <span class="pill ${p.n === 0 ? "zero" : ""}">${p.n === 0 ? "sem plantonista" : plural(p.n, "plantonista", "plantonistas")}</span><span class="p">${PER[p.per]}</span></div>`;
      }).join("")
    : `<div class="pc">Nenhum período crítico neste mês nem no próximo.</div>`)
    + (resto ? `<div class="mais">+ ${plural(resto, "período", "períodos")} nos meses seguintes (escala em montagem).</div>` : "");
}

/* ── visão geral (período escolhido; clique num mês → detalhe) ── */
const COR = { vag: "#00b894", ces: "#257de0", ped: "#ee7fac" };   // validadas (dataviz/validate_palette, claro)
state.periodo = "12m";

function periodos() {
  const anos = [...new Set(relMeses().map((m) => m.id.slice(0, 4)))].sort().reverse();
  return [{ id: "12m", nome: "Últimos 12 meses" }, ...anos.map((a) => ({ id: a, nome: a }))];
}
function mesesPeriodo() {
  const ms = relMeses();
  return state.periodo === "12m" ? ms.slice(-12) : ms.filter((m) => m.id.startsWith(state.periodo));
}
const soma = (ms, c) => ms.reduce((s, m) => s + (m.v[c] ?? 0), 0);

function desenharGeral() {
  const ps = periodos();
  if (!ps.some((p) => p.id === state.periodo)) state.periodo = "12m";
  $("periodos").innerHTML = ps.map((p) => `<button class="chip ${p.id === state.periodo ? "on" : ""}" data-periodo="${p.id}" aria-pressed="${p.id === state.periodo}">${esc(p.nome)}</button>`).join("");
  const ms = mesesPeriodo();
  if (!ms.length) return;
  $("geralPeriodo").textContent = `· ${curtoMes(ms[0].id).toLowerCase()} a ${curtoMes(ms.at(-1).id).toLowerCase()}`;
  desenharResumo(ms); desenharPartos(ms); desenharMapa(ms);
}

function desenharResumo(ms) {
  const cp = ms.filter((m) => m.v["Total de partos"] != null);
  const partos = soma(cp, "Total de partos"), ces = soma(cp, "Cesáreas");
  const mp = ms.filter((m) => m.v["Cesáreas a pedido"] != null);
  const ped = soma(mp, "Cesáreas a pedido"), cesMp = soma(mp, "Cesáreas");
  const metas = state.data.indicadores.taxas.filter((t) => t.meta);
  let ok = 0, tot = 0;
  for (const m of ms) for (const t of metas) { const a = atende(m.v[t.campo], t.meta); if (a != null) { tot++; if (a) ok++; } }
  const parciais = ms.filter((m) => m.situacao === "Parcial").length;
  const k = [
    { v: num(partos), l: "Partos no período", s: `${plural(cp.length, "mês", "meses")} com dado` },
    { v: partos ? pct(ces / partos) : "—", l: "Taxa de cesárea no período", s: "meta < 38%", c: partos && ces / partos >= .38 ? "mal" : "" },
    { v: mp.length ? num(ped) : "—", l: "Cesáreas a pedido", s: mp.length ? `${pct(ped / cesMp, 0)} das cesáreas · ${plural(mp.length, "mês", "meses")} com dado` : "sem dado no período" },
    { v: tot ? `${ok}/${tot}` : "—", l: "Metas cumpridas (mês × indicador)", s: parciais ? `${plural(parciais, "mês parcial", "meses parciais")}` : "todos os meses completos", c: ok < tot ? "mal" : "" },
  ];
  $("resumo").innerHTML = k.map((x) => `<div class="rk ${x.c || ""}"><div class="v">${x.v}</div><div class="l">${esc(x.l)}</div><div class="s">${esc(x.s)}</div></div>`).join("");
}

function desenharPartos(ms) {
  const H = 190;
  const max = Math.max(1, ...ms.map((m) => m.v["Total de partos"] ?? 0));
  const passo = max > 150 ? 50 : max > 60 ? 20 : 10, topo = Math.ceil(max / passo) * passo;
  const temPed = ms.some((m) => m.v["Cesáreas a pedido"] != null);
  $("legPartos").innerHTML = [["vag", "Vaginais (com fórceps)"], ["ces", temPed ? "Demais cesáreas" : "Cesáreas"], ...(temPed ? [["ped", "Cesáreas a pedido"]] : [])]
    .map(([k, n]) => `<span><i class="sw" style="background:${COR[k]}"></i>${n}</span>`).join("");
  let grade = "";
  for (let v = 0; v <= topo; v += passo) grade += `<div class="gl" style="bottom:${(v / topo) * H}px"><span>${v}</span></div>`;
  const cols = ms.map((m) => {
    const t = m.v["Total de partos"], sel = m.id === state.mesId ? "sel" : "";
    if (t == null) return `<button class="col nd ${sel}" data-mes="${m.id}" data-dica="${nomeMes(m.id)}: partos não informados"><span class="tot">—</span><span class="pilha" style="height:${H}px"></span><span class="m">${curtoMes(m.id)}</span></button>`;
    const vag = (m.v["Partos vaginais"] ?? 0) + (m.v["Partos fórceps"] ?? 0), ced = m.v["Cesáreas"] ?? 0, ped = m.v["Cesáreas a pedido"];
    const segs = [["vag", vag], ["ces", ped == null ? ced : ced - ped], ...(ped == null ? [] : [["ped", ped]])];
    const dica = `${nomeMes(m.id)}: ${t} partos · ${vag} vaginais · ${ced} cesáreas (${pct(ced / t, 0)})` + (ped == null ? " · a pedido não informado" : ` · ${ped} a pedido`) + (m.situacao === "Parcial" ? " · relatório parcial" : "");
    return `<button class="col ${sel}" data-mes="${m.id}" data-dica="${esc(dica)}" aria-label="${esc(dica)}">
      <span class="tot">${t}</span>
      <span class="pilha" style="height:${(t / topo) * H}px">${segs.map(([k, v]) => `<i style="background:${COR[k]};flex-grow:${v}"></i>`).join("")}</span>
      <span class="m">${curtoMes(m.id)}${m.situacao === "Parcial" ? "<small>parcial</small>" : ""}</span></button>`;
  }).join("");
  $("grafPartos").innerHTML = `<div class="plot" style="height:${H}px">${grade}</div><div class="cols">${cols}</div>`;
}

function desenharMapa(ms) {
  const th = ms.map((m) => `<th class="${m.id === state.mesId ? "sel" : ""}"><button data-mes="${m.id}">${curtoMes(m.id)}</button>${m.situacao === "Parcial" ? "<small>parcial</small>" : ""}</th>`).join("");
  const linhas = state.data.indicadores.taxas.map((t) => `<tr><td><b>${esc(t.nome)}</b><small>${esc(txtMeta(t.meta))}</small></td>${ms.map((m) => {
    const v = m.v[t.campo], a = atende(v, t.meta), cl = v == null ? "nd" : a === false ? "mal" : a ? "ok" : "neutro";
    return `<td class="${cl} ${m.id === state.mesId ? "sel" : ""}" data-mes="${m.id}" data-dica="${esc(`${t.nome} · ${nomeMes(m.id)}: ${v == null ? "sem dado" : pct(v)}`)}">${v == null ? "—" : pct(v, 0)}</td>`;
  }).join("")}</tr>`).join("");
  $("mapa").innerHTML = `<thead><tr><th>Indicador</th>${th}</tr></thead><tbody>${linhas}</tbody>`;
}

$("periodos").addEventListener("click", (e) => { const b = e.target.closest("[data-periodo]"); if (b) { state.periodo = b.dataset.periodo; desenharGeral(); } });
document.querySelector(".geral").addEventListener("click", (e) => {
  const alvo = e.target.closest("[data-mes]");
  if (alvo && relMeses().some((m) => m.id === alvo.dataset.mes)) irPara(alvo.dataset.mes);
});

/* ── navegação entre meses do relatório ── */
function montarSeletor() {
  $("mesSel").innerHTML = relMeses().map((m) => `<option value="${m.id}">${nomeMes(m.id)}${m.situacao === "Parcial" ? " (parcial)" : ""}</option>`).join("");
}
function irPara(id) {
  state.mesId = id; $("mesSel").value = id;
  const i = relMeses().findIndex((m) => m.id === id);
  $("prev").disabled = i <= 0; $("next").disabled = i >= relMeses().length - 1;
  $("detalheMes").textContent = `· ${nomeMes(id)}`;
  desenharCards(); desenharVolumes(); desenharGeral();
}
$("mesSel").addEventListener("change", (e) => irPara(e.target.value));
$("prev").addEventListener("click", () => { const i = relMeses().findIndex((m) => m.id === state.mesId); if (i > 0) irPara(relMeses()[i - 1].id); });
$("next").addEventListener("click", () => { const i = relMeses().findIndex((m) => m.id === state.mesId); if (i < relMeses().length - 1) irPara(relMeses()[i + 1].id); });

/* ── dica flutuante ── */
const dica = $("dica");
document.addEventListener("pointermove", (ev) => {
  const t = ev.target.closest?.("[data-dica]");
  if (!t) { dica.hidden = true; return; }
  dica.textContent = t.dataset.dica; dica.hidden = false;
  const x = Math.min(ev.clientX + 12, innerWidth - dica.offsetWidth - 8);
  dica.style.left = x + "px"; dica.style.top = ev.clientY + 14 + "px";
});

/* ── carga ── */
async function carregar() {
  try {
    const r = await fetch("data.json", { cache: "no-cache" });
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    if (state.data && d.alterado_em === state.data.alterado_em) return;
    state.data = d;
  } catch (err) {
    if (!state.data) $("listaAlertas").innerHTML = `<div class="sem-alerta">Não foi possível carregar os dados (${esc(err.message)}).</div>`;
    return;
  }
  const lista = alertas();
  desenharAlertas(lista); desenharKpis(lista);
  montarSeletor();
  irPara(state.mesId && relMeses().some((m) => m.id === state.mesId) ? state.mesId : ultimoCompleto().id);
  desenharCobertura(); desenharCriticos();
  $("atualizado").textContent = `Dados atualizados em ${new Intl.DateTimeFormat("pt-BR", { timeZone: BRT, dateStyle: "short", timeStyle: "short" }).format(new Date(state.data.alterado_em))}`;
}
carregar();
setInterval(carregar, REFRESH_MS);
