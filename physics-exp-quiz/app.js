// 大学物理实验期末刷题网站 主逻辑
(function(){
"use strict";
const TYPE_LABEL = {choice:"选择题", fill:"填空题", judge:"判断题", short:"简答题", keti:"课后题"};
const LETTERS = ["A","B","C","D","E","F"];

// ---- 展开所有题目为扁平列表，附带实验信息 ----
const ALL = [];
QB_DATA.forEach((exp, ei)=>{
  ["choice","fill","judge","short","keti"].forEach(type=>{
    exp[type].forEach((q, qi)=>{
      ALL.push({expId:exp.id, expTitle:exp.title, book:exp.book, ei, type, qi, q});
    });
  });
});

// ---- 进度存储 ----
const store = {
  key:"phyexp_quiz_v1",
  load(){ try{ return JSON.parse(localStorage.getItem(this.key))||{} }catch(e){ return {} } },
  save(d){ localStorage.setItem(this.key, JSON.stringify(d)) }
};
let progress = store.load(); // { "expId-type-qi": "right"|"wrong"|"done" }

function pkey(it){ return it.expId+"-"+it.type+"-"+it.qi }
function mark(it, r){ progress[pkey(it)] = r; store.save(progress); renderGlobalStats(); }
function unmarkAll(){ if(confirm("确定清空全部刷题记录吗？")){ progress={}; store.save(progress); renderGlobalStats(); renderHome(); } }

function expStats(ei){
  const items = ALL.filter(x=>x.ei===ei);
  const done = items.filter(x=>progress[pkey(x)]).length;
  const right = items.filter(x=>progress[pkey(x)]==="right").length;
  return {total:items.length, done, right};
}

function renderGlobalStats(){
  const done = ALL.filter(x=>progress[pkey(x)]).length;
  document.getElementById("globalStats").textContent = `已刷 ${done}/${ALL.length}`;
  document.getElementById("totalCount").textContent = ALL.length;
}

const app = document.getElementById("app");

// ---- 首页 ----
function renderHome(){
  let html = `<div class="home">
    <h1>12 个实验 · 全题型题库</h1>
    <div class="desc">选择 / 填空 / 判断 / 简答（含计算）· 全部附答案与解析 · 进度自动保存在本机</div>
    <div class="toolbar">
      <button class="btn primary" onclick="startQuiz(-1,false)">🎲 全部随机刷题</button>
      <button class="btn" onclick="startQuiz(-1,true)">📖 全部顺序刷题</button>
      <button class="btn ghost" onclick="unmarkAll()">清空记录</button>
    </div>
    <div class="exp-grid">`;
  QB_DATA.forEach((exp, ei)=>{
    const s = expStats(ei);
    const pct = s.total? Math.round(s.done/s.total*100):0;
    html += `<div class="exp-card" onclick="renderExp(${ei})">
      <div class="t">${exp.title}</div>
      <div class="b">${exp.book}</div>
      <div class="meta">
        <span class="chip">选择 ${exp.choice.length}</span>
        <span class="chip">填空 ${exp.fill.length}</span>
        <span class="chip">判断 ${exp.judge.length}</span>
        <span class="chip">简答 ${exp.short.length}</span>
        <span class="chip">课后题 ${exp.keti.length}</span>
      </div>
      <div class="prog"><i style="width:${pct}%"></i></div>
    </div>`;
  });
  html += `</div></div>`;
  app.innerHTML = html;
  window.scrollTo(0,0);
}

// ---- 实验详情页 ----
function renderExp(ei){
  const exp = QB_DATA[ei];
  const s = expStats(ei);
  app.innerHTML = `<div class="qhead">
      <span class="back" onclick="renderHome()">← 返回</span>
      <span class="title">${exp.title}</span>
    </div>
    <div class="qcard" style="margin-bottom:12px">
      <div class="b" style="color:var(--sub);font-size:.8rem;margin-bottom:10px">${exp.book}</div>
      <div class="marks" style="justify-content:flex-start">
        <div>共 <b>${s.total}</b> 题</div>
        <div class="g">已刷 ${s.done}</div>
        <div class="r">答对 ${s.right}</div>
      </div>
    </div>
    <div class="toolbar">
      <button class="btn primary" onclick="startQuiz(${ei},false)">🎲 随机刷题</button>
      <button class="btn" onclick="startQuiz(${ei},true)">📖 顺序刷题</button>
      <button class="btn" onclick="startQuiz(${ei},false,'choice')">只刷选择</button>
      <button class="btn" onclick="startQuiz(${ei},false,'short')">只刷简答</button>
    </div>
    <div class="toolbar">
      <button class="btn" onclick="startQuiz(${ei},false,'fill')">只刷填空</button>
      <button class="btn" onclick="startQuiz(${ei},false,'judge')">只刷判断</button>
      <button class="btn" onclick="startQuiz(${ei},false,'keti')">只刷课后题</button>
      <button class="btn ghost" onclick="startQuiz(${ei},false,'wrong')">🔁 错题重刷</button>
    </div>`;
}

// ---- 刷题流程 ----
let quiz = null; // {items, idx, right, wrong, answered}

function startQuiz(ei, ordered, onlyType){
  let items = ALL.filter(x=> ei<0 || x.ei===ei);
  if(onlyType === "wrong"){
    items = items.filter(x=>{
      const p = progress[pkey(x)];
      return p === "wrong";
    });
    if(!items.length){ alert("当前没有错题，去刷几道题吧！"); return; }
  } else if(onlyType){
    items = items.filter(x=>x.type===onlyType);
  }
  if(!ordered){
    for(let i=items.length-1;i>0;i--){
      const j = Math.floor(Math.random()*(i+1));
      [items[i],items[j]] = [items[j],items[i]];
    }
  }
  quiz = {items, idx:0, right:0, wrong:0, answered:false};
  renderQuestion();
}

function renderQuestion(){
  const it = quiz.items[quiz.idx];
  const q = it.q;
  const pct = Math.round(quiz.idx/quiz.items.length*100);
  let body = "";
  if(it.type === "choice"){
    body = q.options.map((o,j)=>
      `<button class="opt" id="opt${j}" onclick="answerChoice(${j})"><span class="k">${LETTERS[j]}</span>${o}</button>`
    ).join("");
  } else if(it.type === "judge"){
    body = `<div class="judge-btns">
      <button class="opt" onclick="answerJudge('对')">✔ 对</button>
      <button class="opt" onclick="answerJudge('错')">✘ 错</button>
    </div>`;
  } else {
    body = `<button class="btn primary reveal-btn" onclick="revealAnswer()">👁 显示答案</button>`;
  }
  app.innerHTML = `
    <div class="qhead">
      <span class="back" onclick="quitQuiz()">← 退出</span>
      <span class="title">${it.expTitle}</span>
    </div>
    <div class="qbar"><i style="width:${pct}%"></i></div>
    <div class="qmeta"><span>第 ${quiz.idx+1} / ${quiz.items.length} 题</span><span>✔${quiz.right}　✘${quiz.wrong}</span></div>
    <div class="qcard">
      <span class="qtype">${TYPE_LABEL[it.type]}</span>
      <div class="qtext">${q.q}</div>
      ${body}
      <div class="answer-box" id="ansBox">
        ${ it.type==="fill" || it.type==="judge" || it.type==="short"
           ? `<div class="ans">【答案】${q.answer}</div>`
           : `<div class="ans">【答案】${q.answer}</div>` }
        ${ q.exp ? `<div class="exp">【解析】${q.exp}</div>` : "" }
        ${ (it.type==="fill"||it.type==="short"||it.type==="keti") ? `
          <div class="qnav">
            <button class="btn" onclick="selfJudge(true)">✔ 我答对了</button>
            <button class="btn" onclick="selfJudge(false)">✘ 答错了/没答出</button>
          </div>` : `
          <div class="qnav">
            <button class="btn primary" onclick="nextQuestion()">下一题 →</button>
          </div>` }
      </div>
    </div>`;
  quiz.answered = false;
}

function refreshMeta(){
  const m = document.querySelector(".qmeta span:last-child");
  if(m) m.textContent = `✔${quiz.right}　✘${quiz.wrong}`;
}

function showAns(){
  document.getElementById("ansBox").classList.add("show");
}

function answerChoice(j){
  if(quiz.answered) return;
  quiz.answered = true;
  const it = quiz.items[quiz.idx];
  const rightIdx = LETTERS.indexOf(it.q.answer);
  document.querySelectorAll(".opt").forEach(el=>el.disabled = true);
  const ok = (j === rightIdx);
  document.getElementById("opt"+rightIdx).classList.add("right");
  if(!ok) document.getElementById("opt"+j).classList.add("wrong");
  ok ? quiz.right++ : quiz.wrong++;
  mark(it, ok ? "right" : "wrong");
  refreshMeta();
  showAns();
}

function answerJudge(v){
  if(quiz.answered) return;
  quiz.answered = true;
  const it = quiz.items[quiz.idx];
  const ok = (v === it.q.answer);
  ok ? quiz.right++ : quiz.wrong++;
  mark(it, ok ? "right" : "wrong");
  document.querySelectorAll(".judge-btns .opt").forEach((el,i)=>{
    el.disabled = true;
    const val = i===0 ? "对":"错";
    if(val === it.q.answer) el.classList.add("right");
    else if(val === v && !ok) el.classList.add("wrong");
  });
  refreshMeta();
  showAns();
}

function revealAnswer(){
  showAns();
  document.querySelector(".reveal-btn").style.display = "none";
}

function selfJudge(ok){
  const it = quiz.items[quiz.idx];
  ok ? quiz.right++ : quiz.wrong++;
  mark(it, ok ? "right" : "wrong");
  nextQuestion();
}

function nextQuestion(){
  quiz.idx++;
  if(quiz.idx >= quiz.items.length){ renderResult(); return; }
  renderQuestion();
}

function quitQuiz(){
  quiz = null;
  renderHome();
}

function renderResult(){
  const total = quiz.items.length;
  const pct = total? Math.round(quiz.right/total*100):0;
  app.innerHTML = `<div class="result">
    <div class="big">${pct}<span style="font-size:1.2rem">%</span></div>
    <div class="sub">本轮共 ${total} 题</div>
    <div class="marks">
      <div class="g">✔ 答对 ${quiz.right}</div>
      <div class="r">✘ 答错 ${quiz.wrong}</div>
    </div>
    <div class="toolbar" style="justify-content:center">
      <button class="btn primary" onclick="renderHome()">返回首页</button>
      <button class="btn" onclick="startQuiz(-1,false,'wrong')">🔁 刷错题</button>
    </div>
  </div>`;
  window.scrollTo(0,0);
}

window.renderHome = renderHome; window.renderExp = renderExp;
window.startQuiz = startQuiz; window.answerChoice = answerChoice;
window.answerJudge = answerJudge; window.revealAnswer = revealAnswer;
window.selfJudge = selfJudge; window.nextQuestion = nextQuestion;
window.quitQuiz = quitQuiz; window.unmarkAll = unmarkAll;

renderGlobalStats();
renderHome();
})();