import React, { useState, useEffect, useRef } from "react";
import { supabase } from "./supabase";
import { buildTimesheetSheet } from "./timesheetTemplate";

// ── Beard Brand ───────────────────────────────────────────────────────────────
const C = {
  bg:"#1a1010",surface:"#241818",card:"#2e1e1e",border:"#3a2525",
  accent:"#c0392b",accentDim:"#3d0f0a",accentHover:"#e74c3c",
  green:"#2dd4a0",greenDim:"#0d3d2e",amber:"#f5a623",amberDim:"#3d2800",
  red:"#e74c3c",redDim:"#3d1010",text:"#ffffff",muted:"#b0a8a4",white:"#ffffff",
  purple:"#a78bfa",purpleDim:"#2e1f5e",gold:"#c9a84c",goldDim:"#3d2e10",
};

const DAYS = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
const DEFAULT_LOCATIONS = ["Office","Jobsite","Remote","Shop","Other"];
const RECORDS_BUCKET = "timesheet-records";
// Company holidays (added 2026-12-15): paid-holiday employees get this many REG hours on the
// Holiday charge code automatically. The code is app_settings.holiday_project_id, or failing
// that the project whose task # is "HOL" (10-11-6035).
const HOLIDAY_HOURS = 8;
function holidayProjectOf(projects,settings) {
  return projects.find(p=>p.id===settings?.holiday_project_id)
    ||projects.find(p=>String(p.task_num||"").trim().toUpperCase()==="HOL")||null;
}
function sanitizeFolder(folder) {
  let f=(folder||"").trim();
  f=f.replace(/\\/g,"/");            // backslashes -> forward slashes (Windows paths)
  f=f.replace(/^[A-Za-z]:\/?/,"");   // strip a leading drive letter like "C:/"
  f=f.replace(/^\/+|\/+$/g,"");      // strip leading/trailing slashes
  f=f.replace(/\/+/g,"/");           // collapse repeated slashes
  return f;
}
function looksLikeLocalPath(folder) {
  const f=folder||"";
  return /^[A-Za-z]:[\\/]/.test(f) || f.includes("\\") || /^(\/|~)/.test(f);
}
function storagePath(folder,filename) {
  const f=sanitizeFolder(folder);
  return f?`${f}/${filename}`:filename;
}
function weekStart() {
  const d=new Date(); const day=d.getDay();
  const diff=day===0?-6:1-day;
  d.setDate(d.getDate()+diff); d.setHours(0,0,0,0); return d;
}
function isConnectionError(msg) {
  if(!msg) return false;
  const m=msg.toLowerCase();
  return m.includes("failed to fetch")||m.includes("networkerror")||m.includes("load failed")||
    m.includes("connection")||m.includes("timeout")||m.includes("unavailable")||
    m.includes("502")||m.includes("503")||m.includes("504");
}

function weekLabel(s) {
  const e=new Date(s); e.setDate(e.getDate()+6);
  const f=d=>d.toLocaleDateString("en-US",{month:"short",day:"numeric"});
  return `${f(s)} – ${f(e)}, ${e.getFullYear()}`;
}
function dateOfDay(ws,i) { const d=new Date(ws); d.setDate(d.getDate()+i); return d.toLocaleDateString("en-US",{month:"short",day:"numeric"}); }
function excelDate(ws,i) { const d=new Date(ws); d.setDate(d.getDate()+i); return d.toLocaleDateString("en-US",{month:"2-digit",day:"2-digit",year:"numeric"}); }
function uid() { return Math.random().toString(36).slice(2,9); }
function todayName() { return ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][new Date().getDay()]; }
function isWeekday() { const d=new Date().getDay(); return d>=1&&d<=5; }
function fmt12(t) { const [h,m]=t.split(":").map(Number); const ap=h>=12?"PM":"AM"; const hh=h%12||12; return `${hh}:${String(m).padStart(2,"0")} ${ap}`; }
function toDateStr(d) { const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),day=String(d.getDate()).padStart(2,"0"); return `${y}-${m}-${day}`; }
function bufToBase64(buf) {
  let binary="";
  const bytes=new Uint8Array(buf);
  for(let i=0;i<bytes.byteLength;i++) binary+=String.fromCharCode(bytes[i]);
  return btoa(binary);
}
function downloadWorkbook(buf,filename) {
  const blob=new Blob([buf],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url; a.download=filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const WS = weekStart();
const WEEK_KEY = toDateStr(WS);

// ── BIM Slideshow ─────────────────────────────────────────────────────────────
const BIM_IMAGES=["/bim-bg.png","/bim-bg-2.png","/bim-bg-3.png","/bim-bg-4.png","/bim-bg-5.png","/bim-bg-6.png","/bim-bg-7.png"];
const FADE_MS=2000, HOLD_MS=7000;

function BeardCanvas() {
  const [current,setCurrent]=useState(()=>Math.floor(Math.random()*BIM_IMAGES.length));
  const [next,setNext]=useState(null);
  const [fading,setFading]=useState(false);
  useEffect(()=>{
    const iv=setInterval(()=>{
      const n=(current+1)%BIM_IMAGES.length;
      setNext(n); setFading(true);
      setTimeout(()=>{ setCurrent(n); setNext(null); setFading(false); },FADE_MS);
    },HOLD_MS);
    return ()=>clearInterval(iv);
  },[current]);

  // Diagonal stripe pattern — alternates within each row AND between rows
  const items=[];
  const stripeSpacingY=80, angleOffset=0.4;
  const canvasW=1600, canvasH=1100;
  let stripeIdx=0;
  for(let y=-100;y<canvasH+100;y+=stripeSpacingY){
    const rowIsBeardFirst=stripeIdx%2===0;
    const depth=stripeIdx%3;
    let itemIdx=0;
    for(let x=-200;x<canvasW+200;x+=220){
      const isBeard=rowIsBeardFirst?itemIdx%2===0:itemIdx%2!==0;
      const opacity=isBeard?[0.32,0.22,0.28][depth]:[0.18,0.12,0.16][depth];
      const size=isBeard?[12,10,11][depth]:[10,9,10][depth];
      const px=x+(y*angleOffset);
      items.push({text:isBeard?'BEARD \u201CONE\u201D':'1% BETTER EVERY DAY',opacity,size,px,py:y,isBeard});
      itemIdx++;
    }
    stripeIdx++;
  }

  const imgBase={position:"absolute",inset:0,backgroundSize:"cover",backgroundPosition:"center",filter:"grayscale(20%) sepia(10%) brightness(1.15) contrast(1.05)",transition:`opacity ${FADE_MS}ms ease-in-out`};
  return(
    <div style={{position:"fixed",inset:0,zIndex:0,overflow:"hidden",pointerEvents:"none"}}>
      {BIM_IMAGES.map((src,idx)=>{
        const iC=idx===current,iN=idx===next;
        const op=iC?(fading?0:.18):iN?(fading?.18:0):0;
        return <div key={src} style={{...imgBase,backgroundImage:`url('${src}')`,opacity:op}}/>;
      })}
      <div style={{position:"absolute",inset:0,background:"rgba(10,5,5,0.38)"}}/>
      <div style={{position:"absolute",inset:0,background:"radial-gradient(ellipse at center,transparent 40%,rgba(40,5,2,0.15) 100%)"}}/>
      <div style={{position:"absolute",inset:0,overflow:"hidden"}}>
        {items.map((item,i)=>(
          <span key={i} style={{
            position:"absolute", left:item.px, top:item.py,
            color:item.isBeard?`rgba(220,80,60,${item.opacity})`:`rgba(240,220,210,${item.opacity})`,
            fontSize:item.size, fontWeight:900, letterSpacing:2,
            textTransform:"uppercase", whiteSpace:"nowrap", userSelect:"none",
          }}>
            {item.text}
          </span>
        ))}
      </div>
    </div>
  );
}

// ── UI Primitives ─────────────────────────────────────────────────────────────
function Badge({color,children}) {
  const map={green:[C.greenDim,C.green],amber:[C.amberDim,C.amber],red:[C.redDim,C.red],purple:[C.purpleDim,C.purple],accent:[C.accentDim,C.accent],gold:[C.goldDim,C.gold]};
  const [bg,fg]=map[color]||[C.accentDim,C.accent];
  return <span style={{background:bg,color:fg,borderRadius:6,padding:"2px 10px",fontSize:11,fontWeight:700,letterSpacing:.5,whiteSpace:"nowrap"}}>{children}</span>;
}
function Btn({children,onClick,variant="primary",small,disabled,style={}}) {
  const base={border:"none",borderRadius:8,cursor:disabled?"not-allowed":"pointer",fontFamily:"inherit",fontWeight:700,letterSpacing:.3,transition:"opacity .15s",opacity:disabled?.45:1,padding:small?"6px 14px":"10px 22px",fontSize:small?12:13,...style};
  const v={primary:{background:C.accent,color:C.white},green:{background:C.green,color:"#05150f"},danger:{background:C.red,color:C.white},ghost:{background:"transparent",color:C.muted,border:`1px solid ${C.border}`},amber:{background:C.amber,color:"#1a0d00"},purple:{background:C.purple,color:"#0d0820"},gold:{background:C.gold,color:"#1a0d00"}};
  return <button style={{...base,...v[variant]}} onClick={onClick} disabled={disabled} onMouseEnter={e=>{if(!disabled)e.currentTarget.style.opacity=".8";}} onMouseLeave={e=>{e.currentTarget.style.opacity=disabled?".45":"1";}}>{children}</button>;
}
function Input({value,onChange,placeholder,type="text",style={},disabled}) {
  return <input type={type} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder} disabled={disabled}
    style={{background:"#0f0f0f",border:`1px solid ${C.border}`,borderRadius:8,color:C.text,fontFamily:"inherit",fontSize:13,padding:"8px 12px",outline:"none",width:"100%",boxSizing:"border-box",...style}}
    onFocus={e=>{e.target.style.borderColor=C.accent;}} onBlur={e=>{e.target.style.borderColor=C.border;}}/>;
}
function Textarea({value,onChange,placeholder,rows=3,disabled}) {
  return <textarea value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder} rows={rows} disabled={disabled}
    style={{background:"#0f0f0f",border:`1px solid ${C.border}`,borderRadius:8,color:C.text,fontFamily:"inherit",fontSize:13,padding:"8px 12px",outline:"none",width:"100%",boxSizing:"border-box",resize:"vertical"}}
    onFocus={e=>{e.target.style.borderColor=C.accent;}} onBlur={e=>{e.target.style.borderColor=C.border;}}/>;
}
function Select({value,onChange,children,style={}}) {
  return <select value={value} onChange={e=>onChange(e.target.value)}
    style={{background:"#0f0f0f",border:`1px solid ${C.border}`,borderRadius:8,color:value?C.text:C.muted,fontFamily:"inherit",fontSize:13,padding:"8px 12px",outline:"none",...style}}>
    {children}
  </select>;
}
const Card=React.forwardRef(({children,style={},solid=false,onClick,},ref)=>{
  return <div ref={ref} onClick={onClick} style={{background:solid?"rgba(8,4,4,0.88)":"rgba(6,4,4,0.22)",border:`1px solid ${C.border}`,borderRadius:12,...style}}>{children}</div>;
});
function SectionHead({children}) {
  return <div style={{color:C.accent,fontWeight:700,fontSize:13,marginBottom:14,display:"flex",alignItems:"center",gap:8}}>
    <div style={{width:3,height:16,background:C.accent,borderRadius:2}}/>{children}
  </div>;
}

// ── Login Screen ──────────────────────────────────────────────────────────────
function LoginScreen({onLogin}) {
  const [mode,setMode]=useState("login");
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [showPw,setShowPw]=useState(false);
  const [name,setName]=useState("");
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);
  const [success,setSuccess]=useState("");

  const handleLogin=async()=>{
    setLoading(true); setError("");
    let data,e;
    try{
      const res=await supabase.auth.signInWithPassword({email,password});
      data=res.data; e=res.error;
    }catch(err){
      setError(isConnectionError(err.message)
        ?"😴 The database appears to be sleeping. Please contact your administrator to wake it up at supabase.com."
        :"Connection error — please check your internet and try again.");
      setLoading(false);return;
    }
    if(e){
      setError(isConnectionError(e.message)
        ?"😴 The database appears to be sleeping. Please contact your administrator to wake it up at supabase.com."
        :e.message);
      setLoading(false);return;
    }
    onLogin(data.user);
    setLoading(false);
  };

  const handleSignup=async()=>{
    if(!name.trim()){setError("Please enter your name.");return;}
    setLoading(true); setError("");
    const {data,error:e}=await supabase.auth.signUp({email,password,options:{data:{name}}});
    if(e){setError(e.message);setLoading(false);return;}
    // Create profile — if an admin already pre-created one for this email (Team invite),
    // claim/re-key it to the real auth id instead of creating a separate blank duplicate.
    if(data.user){
      const {data:existing}=await supabase.from("profiles").select("id").eq("email",email).neq("id",data.user.id).maybeSingle();
      if(existing){
        await supabase.from("profiles").update({id:data.user.id,name:name.trim()}).eq("id",existing.id);
      } else {
        await supabase.from("profiles").upsert({id:data.user.id,name:name.trim(),email,role:"employee",is_manager:false});
      }
    }
    setSuccess("Account created! You can now sign in.");
    setMode("login");
    setLoading(false);
  };

  const handleForgot=async()=>{
    if(!email){setError("Enter your email first.");return;}
    setLoading(true);
    await supabase.auth.resetPasswordForEmail(email,{redirectTo:"https://timesheet-app-snowy.vercel.app"});
    setSuccess("Password reset email sent!");
    setLoading(false);
  };

  return(
    <div style={{minHeight:"100vh",background:C.bg,display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'DM Sans',system-ui,sans-serif",position:"relative"}}>
      <BeardCanvas/>
      <div style={{position:"relative",zIndex:1,width:"100%",maxWidth:420,padding:"0 20px"}}>
        {/* Logo */}
        <div style={{textAlign:"center",marginBottom:32}}>
          <div style={{width:60,height:60,borderRadius:16,background:"linear-gradient(135deg,#8b0000,#c0392b)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 16px",boxShadow:"0 0 24px rgba(192,57,43,0.4)"}}>
            <span style={{fontWeight:900,fontSize:24,color:C.white}}>B</span>
          </div>
          <div style={{display:"flex",alignItems:"baseline",gap:8,justifyContent:"center"}}>
            <span style={{fontWeight:900,fontSize:22,color:C.white,letterSpacing:2}}>BEARD</span>
            <span style={{fontWeight:900,fontSize:22,color:C.accent,letterSpacing:2}}>&ldquo;ONE&rdquo;</span>
          </div>
          <div style={{color:C.muted,fontSize:11,letterSpacing:3,textTransform:"uppercase",marginTop:4}}>VDC Department · Timesheet Platform</div>
        </div>

        <Card style={{padding:28}}>
          <h2 style={{margin:"0 0 20px",color:C.text,fontSize:18,fontWeight:800,textAlign:"center"}}>
            {mode==="login"?"Sign In":mode==="signup"?"Create Account":"Reset Password"}
          </h2>

          {error&&<div style={{background:C.redDim,border:`1px solid ${C.red}`,borderRadius:8,padding:"10px 14px",color:C.red,fontSize:13,marginBottom:16}}>{error}</div>}
          {success&&<div style={{background:C.greenDim,border:`1px solid ${C.green}`,borderRadius:8,padding:"10px 14px",color:C.green,fontSize:13,marginBottom:16}}>{success}</div>}

          <div style={{display:"flex",flexDirection:"column",gap:12}}>
            {mode==="signup"&&(
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>FULL NAME</label>
              <Input value={name} onChange={setName} placeholder="Your full name"/></div>
            )}
            <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>EMAIL</label>
            <Input value={email} onChange={setEmail} placeholder="you@beardintegrated.com" type="email"/></div>
            {mode!=="forgot"&&(
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>PASSWORD</label>
              <div style={{position:"relative"}}>
                <input type={showPw?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••"
                  style={{background:"#0f0f0f",border:`1px solid ${C.border}`,borderRadius:8,color:C.text,fontFamily:"inherit",fontSize:13,padding:"8px 40px 8px 12px",outline:"none",width:"100%",boxSizing:"border-box"}}
                  onFocus={e=>{e.target.style.borderColor=C.accent;}} onBlur={e=>{e.target.style.borderColor=C.border;}}/>
                <button onClick={()=>setShowPw(v=>!v)} type="button"
                  style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",background:"none",border:"none",cursor:"pointer",color:C.muted,fontSize:16,padding:"0 2px",lineHeight:1}}>
                  {showPw?"Hide":"Show"}
                </button>
              </div></div>
            )}
          </div>

          <div style={{marginTop:20}}>
            {mode==="login"&&<Btn variant="primary" style={{width:"100%"}} onClick={handleLogin} disabled={loading}>{loading?"Signing in…":"Sign In"}</Btn>}
            {mode==="signup"&&<Btn variant="primary" style={{width:"100%"}} onClick={handleSignup} disabled={loading}>{loading?"Creating…":"Create Account"}</Btn>}
            {mode==="forgot"&&<Btn variant="amber" style={{width:"100%"}} onClick={handleForgot} disabled={loading}>{loading?"Sending…":"Send Reset Email"}</Btn>}
          </div>

          <div style={{textAlign:"center",marginTop:16,display:"flex",flexDirection:"column",gap:8}}>
            {mode==="login"&&<>
              <button onClick={()=>{setMode("signup");setError("");setSuccess("");}} style={{background:"none",border:"none",color:C.accent,cursor:"pointer",fontSize:13,fontFamily:"inherit"}}>Don't have an account? Sign up</button>
              <button onClick={()=>{setMode("forgot");setError("");setSuccess("");}} style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:12,fontFamily:"inherit"}}>Forgot password?</button>
            </>}
            {mode!=="login"&&<button onClick={()=>{setMode("login");setError("");setSuccess("");}} style={{background:"none",border:"none",color:C.accent,cursor:"pointer",fontSize:13,fontFamily:"inherit"}}>← Back to sign in</button>}
          </div>
        </Card>
      </div>
    </div>
  );
}

// ── Time Off Request Modal ─────────────────────────────────────────────────────────
function PTOModal({profile,onClose,onSubmit}) {
  const [type,setType]=useState("PTO");
  const [startDate,setStartDate]=useState("");
  const [endDate,setEndDate]=useState("");
  const [hours,setHours]=useState("");
  const [reason,setReason]=useState("");
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");

  const handleSubmit=async()=>{
    if(!startDate||!endDate){setError("Please select start and end dates.");return;}
    setLoading(true);
    const {error:e}=await supabase.from("pto_requests").insert({
      employee_id:profile.id, request_type:type,
      start_date:startDate, end_date:endDate,
      hours:parseFloat(hours)||null, reason, status:"pending"
    });
    if(e){setError(e.message);setLoading(false);return;}
    onSubmit();
    onClose();
  };

  return(
    <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.75)",zIndex:200,display:"flex",alignItems:"center",justifyContent:"center"}}>
      <Card style={{padding:28,width:"100%",maxWidth:440}}>
        <h3 style={{margin:"0 0 20px",color:C.text,fontSize:16,fontWeight:800}}>📅 Request Time Off</h3>
        {error&&<div style={{background:C.redDim,color:C.red,borderRadius:8,padding:"10px 14px",fontSize:13,marginBottom:14}}>{error}</div>}
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:6}}>TYPE</label>
            <Select value={type} onChange={setType} style={{width:"100%"}}>
              <option value="PTO">PTO (Paid Time Off)</option>
              <option value="Unpaid">Unpaid Time Off</option>
              <option value="Sick">Sick Leave</option>
              <option value="Holiday">Holiday</option>
              <option value="Jury Duty">Jury Duty</option>
              <option value="Leave of Absence">Leave of Absence</option>
            </Select>
          </div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
            <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:6}}>START DATE</label><Input value={startDate} onChange={setStartDate} type="date"/></div>
            <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:6}}>END DATE</label><Input value={endDate} onChange={setEndDate} type="date"/></div>
          </div>
          <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:6}}>HOURS (optional)</label><Input value={hours} onChange={setHours} type="number" placeholder="e.g. 8"/></div>
          <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:6}}>REASON (optional)</label><Textarea value={reason} onChange={setReason} placeholder="Brief description..." rows={2}/></div>
        </div>
        <div style={{display:"flex",gap:10,justifyContent:"flex-end",marginTop:20}}>
          <Btn variant="ghost" small onClick={onClose}>Cancel</Btn>
          <Btn variant="primary" small onClick={handleSubmit} disabled={loading}>{loading?"Submitting…":"Submit Request"}</Btn>
        </div>
      </Card>
    </div>
  );
}

// ── Employee Timesheet View ───────────────────────────────────────────────────
function EmployeeView({profile,projects,settings}) {
  const [viewWS,setViewWS]=useState(WS);
  const [days,setDays]=useState(()=>DAYS.map((n,i)=>({name:n,date:dateOfDay(WS,i),entries:{},notes:"",report:"",location:""})));
  const [submitted,setSubmitted]=useState(false);
  const [saveState,setSaveState]=useState("idle"); // idle | dirty | saving | saved | error
  // Auto-save plumbing: refs so timers/listeners always see the latest values
  const dirtyRef=useRef(false), savingRef=useRef(false), queuedRef=useRef(false);
  const timerRef=useRef(null), saveFnRef=useRef(null);
  const [loading,setLoading]=useState(true);
  const [timesheetId,setTimesheetId]=useState(null);
  const [rejectionNote,setRejectionNote]=useState("");
  const [showPTO,setShowPTO]=useState(false);
  const [myPTO,setMyPTO]=useState([]);
  const [holidays,setHolidays]=useState(()=>DAYS.map(()=>null)); // holiday name per day of the viewed week
  const [showReminderPanel,setShowReminderPanel]=useState(false);
  const [extraReminder,setExtraReminder]=useState("");
  const [saving,setSaving]=useState(false);
  const locations=settings?.locations||DEFAULT_LOCATIONS;
  const empProjects=projects.filter(p=>p.assigned||p.employee_projects?.some(ep=>ep.employee_id===profile.id));

  const viewWeekKey=toDateStr(viewWS);
  const viewWeekLabel=weekLabel(viewWS);
  const isCurrentWeek=viewWeekKey===WEEK_KEY;

  const shiftWeek=async(dir)=>{
    const d=new Date(viewWS); d.setDate(d.getDate()+(dir*7));
    if(dir>0&&d>WS) return; // don't let employees fill out future weeks
    await flushSave();
    setViewWS(d);
  };

  useEffect(()=>{
    setDays(DAYS.map((n,i)=>({name:n,date:dateOfDay(viewWS,i),entries:{},notes:"",report:"",location:""})));
    setTimesheetId(null); setSubmitted(false); setRejectionNote(""); setSaveState("idle"); dirtyRef.current=false;
    loadTimesheet();
  },[viewWeekKey]);
  useEffect(()=>{ loadMyPTO(); },[]);

  const loadTimesheet=async()=>{
    setLoading(true);
    const weekDates=DAYS.map((_,i)=>{ const d=new Date(viewWS); d.setDate(d.getDate()+i); return toDateStr(d); });
    // Company holidays this week + whether this employee gets paid holidays (spec 5.13/5.14)
    const [{data:hols},{data:pay}]=await Promise.all([
      supabase.from("company_holidays").select("holiday_date,name").gte("holiday_date",weekDates[0]).lte("holiday_date",weekDates[6]),
      supabase.from("employee_pay_settings").select("paid_holidays").eq("user_id",profile.id).maybeSingle(),
    ]);
    const holByDate=Object.fromEntries((hols||[]).map(h=>[h.holiday_date,h.name]));
    setHolidays(weekDates.map(ds=>holByDate[ds]||null));
    const {data:ts}=await supabase.from("timesheets").select("*").eq("employee_id",profile.id).eq("week_start",viewWeekKey).single();
    let entries=[],reports=[],isSubmitted=false;
    if(ts){
      setTimesheetId(ts.id);
      isSubmitted=ts.status==="submitted"||ts.status==="approved";
      setSubmitted(isSubmitted);
      setRejectionNote(ts.status==="rejected"?(ts.rejection_note||""):"");
      entries=(await supabase.from("timesheet_entries").select("*").eq("timesheet_id",ts.id)).data||[];
      reports=(await supabase.from("daily_reports").select("*").eq("timesheet_id",ts.id)).data||[];
    }
    // Paid holidays: put HOLIDAY_HOURS on the Holiday charge code for each company holiday that
    // has no Holiday hours yet (only while the week is still editable). Auto-save then stores it.
    const holProj=holidayProjectOf(projects,settings);
    const canFill=!!pay?.paid_holidays&&!isSubmitted&&holProj&&empProjects.some(p=>p.id===holProj.id);
    let filled=false;
    setDays(DAYS.map((n,i)=>({name:n,date:dateOfDay(viewWS,i),entries:{},notes:"",report:"",location:""})).map((d,i)=>{
      const dayEntries={};
      entries.filter(e=>e.day_name===d.name).forEach(e=>{ dayEntries[e.project_id]={reg:e.reg_hours||"",ot:e.ot_hours||"",dt:e.dt_hours||""}; });
      if(canFill&&holByDate[weekDates[i]]&&!(parseFloat(dayEntries[holProj.id]?.reg)>0)){
        dayEntries[holProj.id]={...(dayEntries[holProj.id]||{ot:"",dt:""}),reg:String(HOLIDAY_HOURS)};
        filled=true;
      }
      const rep=ts?reports.find(r=>r.day_name===d.name):null;
      const base=ts?{notes:rep?.notes||"",report:rep?.report_text||"",location:rep?.location||profile.default_location||""}:{};
      // Company holiday, everyone (paid or not): if the day's daily report is still empty, fill it with
      // "Company Holiday – <name>" and clear the location. Never overwrites text someone typed (2026-12-21).
      const holName=holByDate[weekDates[i]];
      if(holName&&!isSubmitted&&!String(rep?.report_text||"").trim()){
        base.report=`Company Holiday – ${holName}`; base.location=""; base.notes=base.notes||"";
        filled=true;
      }
      return{...d,entries:dayEntries,...base};
    }));
    setLoading(false);
    if(filled){
      dirtyRef.current=true; setSaveState("dirty");
      clearTimeout(timerRef.current);
      timerRef.current=setTimeout(()=>saveFnRef.current(false),1500);
    }
  };

  // Upcoming/open requests only: past requests drop off once their end date passes,
  // so an old rejected request can't stay stuck on the timesheet.
  const loadMyPTO=async()=>{
    const {data}=await supabase.from("pto_requests").select("*").eq("employee_id",profile.id).gte("end_date",toDateStr(new Date())).order("start_date",{ascending:true}).limit(10);
    setMyPTO(data||[]);
  };

  const updateEntry=(dayIdx,projId,field,val)=>{
    setDays(p=>p.map((d,i)=>i===dayIdx?{...d,entries:{...d.entries,[projId]:{...(d.entries[projId]||{}), [field]:val}}}:d));
    markDirty();
  };
  const updateDay=(i,field,val)=>{setDays(p=>p.map((d,idx)=>idx===i?{...d,[field]:val}:d));markDirty();};

  const grandReg=days.reduce((s,d)=>s+empProjects.reduce((ss,p)=>ss+(parseFloat(d.entries[p.id]?.reg)||0),0),0);
  const grandOT=days.reduce((s,d)=>s+empProjects.reduce((ss,p)=>ss+(parseFloat(d.entries[p.id]?.ot)||0),0),0);
  const grandDT=days.reduce((s,d)=>s+empProjects.reduce((ss,p)=>ss+(parseFloat(d.entries[p.id]?.dt)||0),0),0);
  const grandTotal=grandReg+grandOT+grandDT;
  const markDirty=()=>{ dirtyRef.current=true; setSaveState("dirty"); };
  const waitIdle=async()=>{ while(savingRef.current) await new Promise(r=>setTimeout(r,100)); };
  const flushSave=async()=>{
    clearTimeout(timerRef.current);
    await waitIdle();
    if(dirtyRef.current) await saveFnRef.current(false);
  };

  // Writes entries/reports by updating rows in place (upsert) instead of delete-then-insert,
  // so a dropped connection mid-save can never wipe a week. Needs the unique constraints
  // (timesheet_id,project_id,day_name) and (timesheet_id,day_name) — see spec 6.8. If they
  // don't exist yet (Postgres 42P10), falls back to the old delete/insert path.
  const writeRows=async(tsId,entryRows,reportRows)=>{
    let legacy=false;
    if(entryRows.length){
      const {error}=await supabase.from("timesheet_entries").upsert(entryRows,{onConflict:"timesheet_id,project_id,day_name"});
      if(error){ if(error.code==="42P10") legacy=true; else throw error; }
    }
    if(!legacy){
      const {error}=await supabase.from("daily_reports").upsert(reportRows,{onConflict:"timesheet_id,day_name"});
      if(error){ if(error.code==="42P10") legacy=true; else throw error; }
    }
    if(legacy){
      const e1=(await supabase.from("timesheet_entries").delete().eq("timesheet_id",tsId)).error; if(e1) throw e1;
      const e2=(await supabase.from("daily_reports").delete().eq("timesheet_id",tsId)).error; if(e2) throw e2;
      const ents=entryRows.filter(r=>r.reg_hours||r.ot_hours||r.dt_hours);
      const reps=reportRows.filter(r=>r.notes||r.report_text||r.location);
      if(ents.length){ const {error}=await supabase.from("timesheet_entries").insert(ents); if(error) throw error; }
      if(reps.length){ const {error}=await supabase.from("daily_reports").insert(reps); if(error) throw error; }
      return;
    }
    // Clean up rows the employee has cleared out
    const e3=(await supabase.from("timesheet_entries").delete().eq("timesheet_id",tsId).eq("reg_hours",0).eq("ot_hours",0).eq("dt_hours",0)).error; if(e3) throw e3;
    const e4=(await supabase.from("daily_reports").delete().eq("timesheet_id",tsId).eq("notes","").eq("report_text","").eq("location","")).error; if(e4) throw e4;
  };

  const handleSave=async(submit=false)=>{
    if(!submit&&submitted) return true;
    if(savingRef.current){
      if(!submit){ queuedRef.current=true; return true; }
      await waitIdle();
    }
    clearTimeout(timerRef.current);
    savingRef.current=true; dirtyRef.current=false;
    setSaving(true); setSaveState("saving");
    try{
      const weekEnd=new Date(viewWS); weekEnd.setDate(weekEnd.getDate()+6);
      let tsId=timesheetId;
      if(!tsId){
        // Create the week's draft row if it doesn't exist; never overwrite an existing row's status
        const {error:insErr}=await supabase.from("timesheets").upsert({
          employee_id:profile.id, week_start:viewWeekKey,
          week_end:toDateStr(weekEnd), status:"draft", submitted_at:null
        },{onConflict:"employee_id,week_start",ignoreDuplicates:true});
        if(insErr) throw insErr;
        const {data:ts,error:selErr}=await supabase.from("timesheets").select("id,status").eq("employee_id",profile.id).eq("week_start",viewWeekKey).single();
        if(selErr) throw selErr;
        tsId=ts.id; setTimesheetId(tsId);
        if(!submit&&(ts.status==="submitted"||ts.status==="approved")){ setSubmitted(true); setSaveState("idle"); return true; }
      }
      const entryRows=[];
      const reportRows=[];
      for(const day of days){
        for(const proj of empProjects){
          const entry=day.entries[proj.id];
          if(!entry) continue;
          const reg=parseFloat(entry.reg)||0, ot=parseFloat(entry.ot)||0, dt=parseFloat(entry.dt)||0;
          entryRows.push({timesheet_id:tsId,project_id:proj.id,day_name:day.name,reg_hours:reg,ot_hours:ot,dt_hours:dt});
        }
        reportRows.push({timesheet_id:tsId,day_name:day.name,report_text:day.report||"",notes:day.notes||"",location:day.location||""});
      }
      await writeRows(tsId,entryRows,reportRows);
      if(submit){
        const {error}=await supabase.from("timesheets").update({status:"submitted",submitted_at:new Date().toISOString(),rejection_note:null}).eq("id",tsId);
        if(error) throw error;
        setSubmitted(true); setRejectionNote("");
      }
      setSaveState(dirtyRef.current?"dirty":"saved");
      return true;
    }catch(err){
      dirtyRef.current=true;
      setSaveState("error");
      if(submit) alert("Submit failed: "+(err?.message||err)+"\nYour entries are still on screen — please try Submit again.");
      else timerRef.current=setTimeout(()=>saveFnRef.current(false),5000); // retry
      return false;
    }finally{
      savingRef.current=false; setSaving(false);
      if(queuedRef.current){ queuedRef.current=false; if(dirtyRef.current) saveFnRef.current(false); }
    }
  };
  saveFnRef.current=handleSave;

  // Auto-save ~1.5s after the last edit
  useEffect(()=>{
    if(!dirtyRef.current||submitted||loading) return;
    clearTimeout(timerRef.current);
    timerRef.current=setTimeout(()=>saveFnRef.current(false),1500);
  },[days]);

  // Save immediately when the tab is hidden/closed or the view is left; warn if a save is still pending
  useEffect(()=>{
    const flushNow=()=>{ clearTimeout(timerRef.current); if(dirtyRef.current&&!savingRef.current) saveFnRef.current(false); };
    const onVis=()=>{ if(document.visibilityState==="hidden") flushNow(); };
    const onBeforeUnload=(e)=>{ if(dirtyRef.current||savingRef.current){ flushNow(); e.preventDefault(); e.returnValue=""; } };
    document.addEventListener("visibilitychange",onVis);
    window.addEventListener("beforeunload",onBeforeUnload);
    return ()=>{
      document.removeEventListener("visibilitychange",onVis);
      window.removeEventListener("beforeunload",onBeforeUnload);
      flushNow(); // switching to Manager/Admin view unmounts this component
    };
  },[]);

  const timeOptions=[];
  for(let h=7;h<=19;h++) ["00","30"].forEach(m=>{ const v=`${String(h).padStart(2,"0")}:${m}`; if(v!=="13:00") timeOptions.push(v); });

  if(loading) return <div style={{textAlign:"center",padding:60,color:C.muted}}>Loading your timesheet…</div>;

  return(
    <div style={{maxWidth:780,margin:"0 auto",position:"relative",zIndex:1}}>
      {showPTO&&<PTOModal profile={profile} onClose={()=>setShowPTO(false)} onSubmit={loadMyPTO}/>}

      <div style={{position:"sticky",top:113,zIndex:40,background:"rgba(6,4,4,0.22)",padding:"10px 16px",borderRadius:10,border:`1px solid ${C.border}`,marginBottom:20}}>
        {/* Row 1: Name + hours summary + status */}
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:8,marginBottom:8}}>
          <div>
            <h2 style={{margin:0,color:C.text,fontSize:20,fontWeight:900}}>{profile.name}</h2>
            <div style={{display:"flex",alignItems:"center",gap:6,marginTop:2}}>
              <button onClick={()=>shiftWeek(-1)} style={{background:"none",border:`1px solid ${C.border}`,borderRadius:6,color:C.muted,cursor:"pointer",padding:"1px 8px",fontSize:14,lineHeight:1}}>‹</button>
              <span style={{color:C.muted,fontSize:12}}>{viewWeekLabel}</span>
              <button onClick={()=>shiftWeek(1)} disabled={isCurrentWeek} style={{background:"none",border:`1px solid ${C.border}`,borderRadius:6,color:isCurrentWeek?C.border:C.muted,cursor:isCurrentWeek?"default":"pointer",padding:"1px 8px",fontSize:14,lineHeight:1}}>›</button>
              {!isCurrentWeek&&<button onClick={async()=>{await flushSave();setViewWS(WS);}} style={{background:"none",border:`1px solid ${C.accent}`,borderRadius:6,color:C.accent,cursor:"pointer",padding:"1px 8px",fontSize:10,fontWeight:700}}>This Week</button>}
              <span style={{color:C.gold,fontSize:12}}>· #{profile.emp_no||"No Emp# yet"}</span>
            </div>
          </div>
          <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
            <div style={{background:C.accentDim,borderRadius:8,padding:"6px 12px",fontWeight:800,fontSize:12,color:C.accent,border:`1px solid ${C.accent}33`}}>
              REG {grandReg.toFixed(1)} · OT {grandOT.toFixed(1)} · DT {grandDT.toFixed(1)} · <span style={{color:C.green}}>Total {grandTotal.toFixed(1)}</span>
            </div>
            {submitted?<Badge color="green">✓ Submitted</Badge>:<>
              {rejectionNote&&<Badge color="red">✗ Rejected</Badge>}
              {(saveState==="dirty"||saveState==="saving")&&<Badge color="amber">Saving…</Badge>}
              {saveState==="saved"&&<Badge color="green">✓ All changes saved</Badge>}
              {saveState==="error"&&<Badge color="red">⚠ Not saved — retrying</Badge>}
            </>}
          </div>
        </div>
        {/* Row 2: Action buttons */}
        <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:8,flexWrap:"wrap",borderTop:`1px solid ${C.border}`,paddingTop:8}}>
          <Btn variant="ghost" small onClick={()=>setShowPTO(true)}>📅 Request Time Off</Btn>
          <Btn variant="ghost" small onClick={()=>setShowReminderPanel(r=>!r)}>🔔 Reminders</Btn>
          {!submitted&&<>
            <Btn variant="primary" small onClick={()=>handleSave(true)} disabled={grandTotal===0||saving}>Submit ✓</Btn>
          </>}
        </div>
      </div>

      {rejectionNote&&(
        <div style={{background:C.redDim,border:`1px solid ${C.red}`,borderRadius:10,padding:"14px 20px",color:C.red,marginBottom:20}}>
          <div style={{fontWeight:800,marginBottom:4}}>✗ Timesheet Rejected</div>
          <div style={{fontWeight:400,color:C.text,fontSize:13}}>{rejectionNote}</div>
          <div style={{fontWeight:400,color:C.muted,fontSize:12,marginTop:6}}>Make the requested changes below and resubmit.</div>
        </div>
      )}

      {showReminderPanel&&(
        <Card style={{padding:18,marginBottom:20}}>
          <div style={{fontWeight:800,color:C.text,fontSize:14,marginBottom:14}}>🔔 Reminder Settings</div>
          <div style={{background:"rgba(8,4,4,0.88)",borderRadius:10,padding:"12px 16px",marginBottom:12,display:"flex",justifyContent:"space-between",alignItems:"center",border:`1px solid ${C.border}`}}>
            <div><div style={{fontWeight:700,color:C.text,fontSize:13}}>Default Reminder</div><div style={{color:C.muted,fontSize:12}}>Mon–Thu at 1:30 PM · Fri at 10:30 AM</div></div>
            <Badge color="green">Always On</Badge>
          </div>
          <div style={{display:"flex",gap:10,alignItems:"center"}}>
            <Select value={extraReminder} onChange={setExtraReminder} style={{flex:1}}>
              <option value="">— No extra reminder —</option>
              {timeOptions.map(t=><option key={t} value={t}>{fmt12(t)}</option>)}
            </Select>
            <span style={{color:C.muted,fontSize:12}}>Additional reminder</span>
          </div>
        </Card>
      )}


      {/* PTO history */}
      {myPTO.length>0&&(
        <Card style={{padding:16,marginBottom:20}}>
          <div style={{fontWeight:700,color:C.text,fontSize:13,marginBottom:12}}>My Time Off Requests</div>
          {myPTO.map(req=>(
            <div key={req.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"8px 0",borderBottom:`1px solid ${C.border}`,fontSize:13}}>
              <div>
                <span style={{color:C.gold,fontWeight:700}}>{req.request_type}</span>
                <span style={{color:C.muted,marginLeft:10}}>{req.start_date} → {req.end_date}</span>
                {req.reason&&<span style={{color:C.muted,marginLeft:8,fontSize:12}}>· {req.reason}</span>}
              </div>
              <Badge color={req.status==="approved"?"green":req.status==="rejected"?"red":"amber"}>
                {req.status.charAt(0).toUpperCase()+req.status.slice(1)}
              </Badge>
            </div>
          ))}
        </Card>
      )}

      {days.map((day,i)=>{
        const isToday=isCurrentWeek&&day.name===todayName();
        const dReg=empProjects.reduce((s,p)=>s+(parseFloat(day.entries[p.id]?.reg)||0),0);
        const dOT=empProjects.reduce((s,p)=>s+(parseFloat(day.entries[p.id]?.ot)||0),0);
        const dDT=empProjects.reduce((s,p)=>s+(parseFloat(day.entries[p.id]?.dt)||0),0);
        return(
          <Card key={day.name} style={{marginBottom:14,overflow:"hidden",border:`1px solid ${isToday?C.accent:C.border}`,boxShadow:isToday?`0 0 0 1px ${C.accent}22`:"none",background:"rgba(6,4,4,0.22)"}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"12px 18px",borderBottom:`1px solid ${C.border}`,background:isToday?`linear-gradient(90deg,rgba(100,20,12,0.70),rgba(20,10,10,0.45))`:"rgba(15,10,10,0.35)"}}>
              <div style={{display:"flex",alignItems:"center",gap:10}}>
                <span style={{fontWeight:900,color:isToday?C.accent:C.text,fontSize:14}}>{day.name}</span>
                <span style={{color:C.muted,fontSize:12}}>{day.date}</span>
                {isToday&&<Badge color="accent">Today</Badge>}
                {holidays[i]&&<Badge color="gold">🎉 Company Holiday: {holidays[i]}</Badge>}
              </div>
              <div style={{display:"flex",gap:12,fontSize:12,color:C.muted}}>
                <span>REG <strong style={{color:C.text}}>{dReg.toFixed(1)}</strong></span>
                <span>OT <strong style={{color:dOT>0?C.amber:C.text}}>{dOT.toFixed(1)}</strong></span>
                <span>DT <strong style={{color:dDT>0?C.red:C.text}}>{dDT.toFixed(1)}</strong></span>
                <span style={{color:C.green,fontWeight:800}}>{(dReg+dOT+dDT).toFixed(1)} hrs</span>
              </div>
            </div>
            <div style={{padding:18}}>
              {/* Location */}
              <div style={{marginBottom:14}}>
                <label style={{color:C.muted,fontSize:11,fontWeight:700,letterSpacing:.8,textTransform:"uppercase",display:"block",marginBottom:8}}>📍 Location</label>
                <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                  {locations.map(loc=>(
                    <button key={loc} onClick={()=>!submitted&&updateDay(i,"location",day.location===loc?"":loc)}
                      style={{background:day.location===loc?C.accentDim:"#0f0f0f",border:`1px solid ${day.location===loc?C.accent:C.border}`,borderRadius:8,color:day.location===loc?C.accent:C.muted,cursor:submitted?"default":"pointer",fontFamily:"inherit",fontSize:12,padding:"5px 12px"}}>
                      {loc}
                    </button>
                  ))}
                  {!submitted&&<Input value={locations.includes(day.location)?"":(day.location||"")} onChange={v=>updateDay(i,"location",v)} placeholder="Custom…" style={{width:130,fontSize:12,padding:"5px 10px"}}/>}
                </div>
              </div>

              {/* Hours grid */}
              <div style={{marginBottom:14}}>
                <div style={{display:"grid",gridTemplateColumns:"2fr 1fr 1fr 1fr",gap:8,marginBottom:6}}>
                  <div style={{color:C.muted,fontSize:11,fontWeight:700,letterSpacing:.8}}>PROJECT / TASK</div>
                  <div style={{color:C.muted,fontSize:11,fontWeight:700,letterSpacing:.8,textAlign:"center"}}>REG</div>
                  <div style={{color:C.amber,fontSize:11,fontWeight:700,letterSpacing:.8,textAlign:"center"}}>OT</div>
                  <div style={{color:C.red,fontSize:11,fontWeight:700,letterSpacing:.8,textAlign:"center"}}>DT</div>
                </div>
                {empProjects.map(proj=>{
                  const entry=day.entries[proj.id]||{reg:"",ot:"",dt:""};
                  return(
                    <div key={proj.id} style={{display:"grid",gridTemplateColumns:"2fr 1fr 1fr 1fr",gap:8,marginBottom:8,alignItems:"center"}}>
                      <div style={{background:"#0f0f0f",borderRadius:8,padding:"8px 12px",border:`1px solid ${C.border}`}}>
                        <span style={{color:C.gold,fontWeight:700,fontSize:13}}>{proj.project_name||proj.project_num}</span>
                        <span style={{color:C.accent,fontSize:11,marginLeft:8}}>{proj.project_num}</span>
                        <span style={{color:C.muted,fontSize:11,marginLeft:6}}>{proj.task_num}</span>
                      </div>
                      <Input value={entry.reg||""} onChange={v=>updateEntry(i,proj.id,"reg",v)} placeholder="0" type="number" disabled={submitted} style={{textAlign:"center"}}/>
                      <Input value={entry.ot||""} onChange={v=>updateEntry(i,proj.id,"ot",v)} placeholder="0" type="number" disabled={submitted} style={{textAlign:"center",borderColor:entry.ot?C.amber:C.border}}/>
                      <Input value={entry.dt||""} onChange={v=>updateEntry(i,proj.id,"dt",v)} placeholder="0" type="number" disabled={submitted} style={{textAlign:"center",borderColor:entry.dt?C.red:C.border}}/>
                    </div>
                  );
                })}
              </div>
              <div style={{marginBottom:12}}>
                <label style={{color:C.muted,fontSize:11,fontWeight:700,letterSpacing:.8,textTransform:"uppercase",display:"block",marginBottom:6}}>Notes</label>
                <Textarea value={day.notes} onChange={v=>updateDay(i,"notes",v)} placeholder="Overtime reason, absence codes…" rows={2} disabled={submitted}/>
              </div>
              <div>
                <label style={{color:C.muted,fontSize:11,fontWeight:700,letterSpacing:.8,textTransform:"uppercase",display:"block",marginBottom:6}}>Daily Report <span style={{color:C.accent,fontSize:10}}>→ Daily Report spreadsheet</span></label>
                <Textarea value={day.report} onChange={v=>updateDay(i,"report",v)} placeholder="What did you accomplish today? Blockers, milestones, updates?" rows={3} disabled={submitted}/>
              </div>
            </div>
          </Card>
        );
      })}


      {submitted&&<div style={{background:C.greenDim,border:`1px solid ${C.green}`,borderRadius:10,padding:"14px 20px",color:C.green,fontWeight:700,textAlign:"center",marginTop:8}}>Timesheet submitted. Your manager will review and send to payroll.</div>}
    </div>
  );
}

// ── Manager View ──────────────────────────────────────────────────────────────
function ManagerView({employees,projects,settings}) {
  const [selected,setSelected]=useState(null);
  const [detail,setDetail]=useState(null);
  const [ptoRequests,setPtoRequests]=useState([]);
  const [ptoUpcoming,setPtoUpcoming]=useState([]);
  const [status,setStatus]=useState("");
  const [ptoMsg,setPtoMsg]=useState("");
  const [denyId,setDenyId]=useState(null);
  const [denyNote,setDenyNote]=useState("");
  const [rejectNote,setRejectNote]=useState("");
  const [showReject,setShowReject]=useState(null);
  const [timesheets,setTimesheets]=useState([]);
  const [loading,setLoading]=useState(true);
  const [reviewWS,setReviewWS]=useState(WS);

  const reviewWeekKey=toDateStr(reviewWS);
  const reviewWeekLabel=weekLabel(reviewWS);

  const shiftWeek=(dir)=>{
    const d=new Date(reviewWS); d.setDate(d.getDate()+(dir*7));
    setReviewWS(d); setSelected(null); setDetail(null);
  };

  useEffect(()=>{ loadData(); },[reviewWeekKey]);

  const loadData=async()=>{
    setLoading(true);
    const {data:ts}=await supabase.from("timesheets").select("*,profiles(name,emp_no)").eq("week_start",reviewWeekKey);
    const {data:pto}=await supabase.from("pto_requests").select("*,profiles(name)").eq("status","pending").order("start_date",{ascending:true});
    const {data:up}=await supabase.from("pto_requests").select("*,profiles(name)").eq("status","approved").gte("end_date",toDateStr(new Date())).order("start_date",{ascending:true});
    setTimesheets(ts||[]); setPtoRequests(pto||[]); setPtoUpcoming(up||[]);
    setLoading(false);
  };

  const detailRef=useRef(null);
  const loadDetail=async(empId,tsId)=>{
    const {data:entries}=await supabase.from("timesheet_entries").select("*").eq("timesheet_id",tsId);
    const {data:reports}=await supabase.from("daily_reports").select("*").eq("timesheet_id",tsId);
    setDetail({empId,tsId,entries:entries||[],reports:reports||[]});
    setSelected(empId);
    setTimeout(()=>detailRef.current?.scrollIntoView({behavior:"smooth",block:"start"}),100);
  };

  const handleApprove=async(tsId)=>{
    await supabase.from("timesheets").update({status:"approved",approved_at:new Date().toISOString()}).eq("id",tsId);
    const prevSelected=selected; const prevDetail=detail;
    setStatus("✓ Timesheet approved!"); await loadData();
    if(prevSelected&&prevDetail){ setSelected(prevSelected); setDetail(prevDetail); }
  };

  const handleReject=async(tsId)=>{
    const{error}=await supabase.from("timesheets").update({status:"rejected",rejected_at:new Date().toISOString(),rejection_note:rejectNote}).eq("id",tsId);
    setShowReject(null); setRejectNote("");
    setStatus(error?`Reject failed: ${error.message}`:"Timesheet sent back to employee.");
    loadData();
  };

  // Approve/deny, then email the employee (api/pto-decision-email.js, added 2026-12-15).
  // The status save is what counts; an email failure is reported but doesn't undo it.
  const handlePTO=async(id,approved,note="")=>{
    const {error}=await supabase.from("pto_requests").update({status:approved?"approved":"rejected",reviewed_at:new Date().toISOString()}).eq("id",id);
    if(error){setPtoMsg(`⚠ Could not save: ${error.message}`);return;}
    setDenyId(null); setDenyNote("");
    setPtoMsg(approved?"✓ Approved. Emailing employee…":"Denied. Emailing employee…");
    loadData();
    try{
      const{data:{session}}=await supabase.auth.getSession();
      const r=await fetch("/api/pto-decision-email",{
        method:"POST",
        headers:{Authorization:`Bearer ${session?.access_token}`,"Content-Type":"application/json"},
        body:JSON.stringify({requestId:id,note}),
      });
      const result=await r.json().catch(()=>({}));
      const verb=approved?"✓ Approved":"Denied";
      const mgr=result.manager;
      const mgrText=!mgr?"":mgr.ok?` Your calendar invite went to ${mgr.to}.`:` Your calendar invite failed (${mgr.error}).`;
      setPtoMsg(r.ok&&result.ok?`${verb}. Email${approved?" + calendar invite":""} sent to ${result.to}.${mgrText}`
        :result.skipped?`${verb}. No email sent (${result.skipped}).`
        :`${verb}, but the email failed (${result.error||r.status}). Let the employee know directly.`);
    }catch(e){
      setPtoMsg(`${approved?"✓ Approved":"Denied"}, but the email failed (${e.message}). Let the employee know directly.`);
    }
  };

  const exportTimesheets=async()=>{
    const submitted=timesheets.filter(t=>t.status==="submitted"||t.status==="approved");
    if(!submitted.length){setStatus("No submitted timesheets to export.");return;}
    setStatus("Building Excel files…");

    // Load all entries and reports for all submitted timesheets
    const allData=await Promise.all(submitted.map(async ts=>{
      const {data:entries}=await supabase.from("timesheet_entries").select("*").eq("timesheet_id",ts.id);
      const {data:reports}=await supabase.from("daily_reports").select("*").eq("timesheet_id",ts.id);
      return{ts,entries:entries||[],reports:reports||[]};
    }));

    const ExcelJS=window.ExcelJS;
    if(!ExcelJS){setStatus("Excel library not loaded. Please refresh and try again.");return;}

    // Dates are anchored to the week actually being reviewed (reviewWS), not "today"
    const weekEnd=new Date(reviewWS); weekEnd.setDate(weekEnd.getDate()+6);
    const weekEndKey=toDateStr(weekEnd);
    const supervisorName=settings?.supervisor||"Daniel Hancock";

    // Combined multi-tab workbook — one tab per employee, matching the BIS company timesheet template (downloaded)
    const combinedWb=new ExcelJS.Workbook();
    allData.forEach(({ts,entries})=>{
      const emp=employees.find(e=>e.id===ts.employee_id)||ts.profiles||{};
      buildTimesheetSheet(combinedWb,(emp.emp_no||emp.name||"Employee").substring(0,31),{emp,projects,entries,weekEndDate:weekEnd,supervisorName,DAYS});
    });
    const combinedBuf=await combinedWb.xlsx.writeBuffer();
    // Browser downloads are optional (Admin → Settings, off by default since 2026-12-18): the files
    // are emailed and archived anyway, and Daniel's Power Automate flow files the emailed copies.
    const downloadOnExport=settings?.download_on_export==="true";
    if(downloadOnExport) downloadWorkbook(combinedBuf,`BIS_VDC_Timesheets_${weekEndKey}.xlsx`);

    // Daily reports workbook — single tab, all employees (downloaded)
    const reportsWb=new ExcelJS.Workbook();
    const reportsWs=reportsWb.addWorksheet("Daily Reports");
    reportsWs.columns=[{width:20},{width:12},{width:11},{width:11},{width:14},{width:26},{width:60}];
    reportsWs.addRow(["EMPLOYEE","EMP #","DAY","DATE","LOCATION","NOTES","DAILY REPORT"]).font={bold:true};
    allData.forEach(({ts,reports})=>{
      const emp=employees.find(e=>e.id===ts.employee_id)||ts.profiles||{};
      DAYS.forEach((day,i)=>{
        const rep=(reports||[]).find(r=>r.day_name===day);
        if(!rep||(!rep.location&&!rep.notes&&!rep.report_text)) return;
        const d=new Date(reviewWS); d.setDate(d.getDate()+i);
        reportsWs.addRow([emp.name||"",emp.emp_no||"",day,d.toLocaleDateString("en-US",{month:"2-digit",day:"2-digit",year:"numeric"}),rep.location||"",rep.notes||"",rep.report_text||""]);
      });
    });
    const reportsBuf=await reportsWb.xlsx.writeBuffer();
    if(downloadOnExport) downloadWorkbook(reportsBuf,`BIS_VDC_DailyReports_${weekEndKey}.xlsx`);

    // Archive record copies to Supabase Storage, and keep a base64 copy of each for emailing the employee
    setStatus("Archiving record copies…");
    let archived=0; const skipped=[]; const employeeTimesheets=[];
    for(const {ts,entries} of allData){
      const emp=employees.find(e=>e.id===ts.employee_id)||ts.profiles||{};
      const wb=new ExcelJS.Workbook();
      buildTimesheetSheet(wb,(emp.emp_no||emp.name||"Employee").substring(0,31),{emp,projects,entries,weekEndDate:weekEnd,supervisorName,DAYS});
      const buf=await wb.xlsx.writeBuffer();
      employeeTimesheets.push({employeeId:ts.employee_id,base64:bufToBase64(buf)});
      if(!emp.timesheet_file_location){ skipped.push(emp.name||emp.emp_no||"Unknown employee"); continue; }
      const blob=new Blob([buf],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
      const path=storagePath(emp.timesheet_file_location,`BIS_VDC_Timesheet_${emp.emp_no||emp.id}_${weekEndKey}.xlsx`);
      const{error}=await supabase.storage.from(RECORDS_BUCKET).upload(path,blob,{upsert:true,contentType:blob.type});
      if(error) skipped.push(`${emp.name||emp.emp_no} (${error.message})`); else archived++;
    }

    let reportArchiveMsg;
    if(settings?.daily_report_file_location){
      const blob=new Blob([reportsBuf],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
      const path=storagePath(settings.daily_report_file_location,`BIS_VDC_DailyReports_${weekEndKey}.xlsx`);
      const{error}=await supabase.storage.from(RECORDS_BUCKET).upload(path,blob,{upsert:true,contentType:blob.type});
      reportArchiveMsg=error?` Daily report archive failed: ${error.message}.`:" Daily report archived.";
    } else {
      reportArchiveMsg=" Daily report archive skipped (no folder set in Settings).";
    }

    // Email timesheets workbook to payroll and daily report workbook to manager (see api/send-export-email.js)
    setStatus("Emailing payroll and manager…");
    let emailMsg;
    try{
      const timesheetsBase64=bufToBase64(combinedBuf);
      const dailyReportBase64=bufToBase64(reportsBuf);
      const{data:{session}}=await supabase.auth.getSession();
      const r=await fetch("/api/send-export-email",{
        method:"POST",
        headers:{Authorization:`Bearer ${session?.access_token}`,"Content-Type":"application/json"},
        body:JSON.stringify({weekEndKey,timesheetsBase64,dailyReportBase64,employeeTimesheets}),
      });
      const result=await r.json();
      if(r.ok){
        const describe=(label,rr)=>rr?.skipped?`${label} skipped (${rr.skipped})`:rr?.ok?`${label} sent`:`${label} failed (${rr?.error||rr?.status||"unknown error"})`;
        const empResults=result.employees||[];
        const empSent=empResults.filter(e=>e.ok).length;
        const empIssues=empResults.filter(e=>!e.ok).map(e=>`${e.email||e.employeeId}${e.skipped?` (${e.skipped})`:e.error?` (${e.error})`:""}`);
        emailMsg=` ${describe("Payroll email",result.payroll)}. ${describe("Manager email",result.manager)}. Employee copies: ${empSent}/${empResults.length} sent${empIssues.length?` (issues: ${empIssues.join(", ")})`:""}.`;
      } else {
        emailMsg=` Email send failed: ${result?.error||r.status}.`;
      }
    }catch(err){
      emailMsg=` Email send failed: ${err.message}.`;
    }

    setStatus(`✓ Exported ${allData.length} employee tab${allData.length>1?"s":""} + daily reports. Archived ${archived}/${allData.length} employee record${allData.length>1?"s":""} to Storage.${skipped.length?` Skipped: ${skipped.join(", ")}.`:""}${reportArchiveMsg}${emailMsg}`);
  };

  if(loading) return <div style={{textAlign:"center",padding:60,color:C.muted}}>Loading…</div>;

  const submitted=timesheets.filter(t=>t.status==="submitted"||t.status==="approved");
  const pending=employees.filter(e=>!timesheets.find(t=>t.employee_id===e.id&&(t.status==="submitted"||t.status==="approved")));

  return(
    <div style={{maxWidth:780,margin:"0 auto",position:"relative",zIndex:1}}>
      {showReject&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.75)",zIndex:200,display:"flex",alignItems:"center",justifyContent:"center"}}>
          <Card solid style={{padding:24,width:"100%",maxWidth:400}}>
            <h3 style={{margin:"0 0 14px",color:C.text}}>Reject Timesheet</h3>
            <Textarea value={rejectNote} onChange={setRejectNote} placeholder="Reason for rejection (employee will see this)…" rows={3}/>
            <div style={{display:"flex",gap:10,justifyContent:"flex-end",marginTop:14}}>
              <Btn variant="ghost" small onClick={()=>setShowReject(null)}>Cancel</Btn>
              <Btn variant="danger" small onClick={()=>handleReject(showReject)}>Send Back</Btn>
            </div>
          </Card>
        </div>
      )}

      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:24,flexWrap:"wrap",gap:12,position:"sticky",top:113,zIndex:40,background:"rgba(8,4,4,0.88)",padding:"10px 16px",borderRadius:10,border:`1px solid ${C.border}`}}>
        <div>
          <h2 style={{margin:0,color:C.text,fontSize:22,fontWeight:900}}>Manager Review</h2>
          <div style={{display:"flex",alignItems:"center",gap:8,marginTop:6}}>
            <button onClick={()=>shiftWeek(-1)} style={{background:"none",border:`1px solid ${C.border}`,borderRadius:6,color:C.muted,cursor:"pointer",padding:"2px 10px",fontSize:16,lineHeight:1}}>‹</button>
            <span style={{color:C.muted,fontSize:13}}>{reviewWeekLabel}</span>
            <button onClick={()=>shiftWeek(1)} style={{background:"none",border:`1px solid ${C.border}`,borderRadius:6,color:C.muted,cursor:"pointer",padding:"2px 10px",fontSize:16,lineHeight:1}}>›</button>
            {reviewWeekKey!==WEEK_KEY&&<button onClick={()=>{setReviewWS(WS);setSelected(null);setDetail(null);}} style={{background:"none",border:`1px solid ${C.accent}`,borderRadius:6,color:C.accent,cursor:"pointer",padding:"2px 8px",fontSize:11,fontWeight:700}}>Today</button>}
          </div>
        </div>
        <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
          <Badge color={submitted.length>0?"green":"amber"}>{submitted.length}/{employees.length} submitted</Badge>
          {pending.length>0&&<Badge color="red">⚠ {pending.length} not submitted</Badge>}
        </div>
      </div>

      {ptoMsg&&<div style={{marginBottom:16,padding:"12px 16px",borderRadius:8,background:ptoMsg.includes("failed")||ptoMsg.startsWith("⚠")?C.redDim:C.greenDim,color:ptoMsg.includes("failed")||ptoMsg.startsWith("⚠")?C.red:C.green,fontSize:13}}>{ptoMsg}</div>}

      {/* PTO Requests */}
      {ptoRequests.length>0&&(
        <Card solid style={{padding:20,marginBottom:24}}>
          <SectionHead>📅 Pending Time Off Requests</SectionHead>
          {ptoRequests.map(req=>(
            <div key={req.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 0",borderBottom:`1px solid ${C.border}`,gap:12,flexWrap:"wrap"}}>
              <div>
                <span style={{color:C.text,fontWeight:700}}>{req.profiles?.name}</span>
                <span style={{color:C.gold,marginLeft:10,fontSize:13}}>{req.request_type}</span>
                <span style={{color:C.muted,marginLeft:10,fontSize:13}}>{req.start_date} → {req.end_date}</span>
                {req.reason&&<span style={{color:C.muted,marginLeft:8,fontSize:12}}>· {req.reason}</span>}
              </div>
              {denyId===req.id?(
                <div style={{display:"flex",gap:8,alignItems:"center",flex:"1 1 100%"}}>
                  <Input value={denyNote} onChange={setDenyNote} placeholder="Optional note to the employee (included in the email)" style={{flex:1}}/>
                  <Btn variant="danger" small onClick={()=>handlePTO(req.id,false,denyNote)}>Confirm Deny</Btn>
                  <Btn variant="ghost" small onClick={()=>{setDenyId(null);setDenyNote("");}}>Cancel</Btn>
                </div>
              ):(
                <div style={{display:"flex",gap:8}}>
                  <Btn variant="green" small onClick={()=>handlePTO(req.id,true)}>✓ Approve</Btn>
                  <Btn variant="danger" small onClick={()=>{setDenyId(req.id);setDenyNote("");}}>✕ Deny</Btn>
                </div>
              )}
            </div>
          ))}
        </Card>
      )}

      {/* Upcoming approved time off */}
      {ptoUpcoming.length>0&&(
        <Card solid style={{padding:20,marginBottom:24}}>
          <SectionHead>🗓 Upcoming Time Off</SectionHead>
          {ptoUpcoming.map(req=>(
            <div key={req.id} style={{display:"flex",alignItems:"center",padding:"8px 0",borderBottom:`1px solid ${C.border}`,gap:12,flexWrap:"wrap",fontSize:13}}>
              <span style={{color:C.text,fontWeight:700}}>{req.profiles?.name}</span>
              <span style={{color:C.gold}}>{req.request_type}</span>
              <span style={{color:C.muted}}>{req.start_date} → {req.end_date}</span>
              {req.hours&&<span style={{color:C.muted,fontSize:12}}>· {req.hours} hrs</span>}
            </div>
          ))}
        </Card>
      )}

      {/* Employee cards */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:14,marginBottom:24}}>
        {employees.map(emp=>{
          const ts=timesheets.find(t=>t.employee_id===emp.id);
          const sub=ts&&(ts.status==="submitted"||ts.status==="approved");
          return(
            <Card solid key={emp.id} style={{padding:16,cursor:sub?"pointer":"default",border:`1px solid ${sub?C.accent:C.border}`}}
              onClick={()=>sub&&(selected===emp.id?(setSelected(null),setDetail(null)):loadDetail(emp.id,ts.id))}>
              <div style={{fontWeight:900,color:C.text,fontSize:14,marginBottom:2}}>{emp.name}</div>
              <div style={{color:C.gold,fontSize:12,marginBottom:10}}>{emp.emp_no||"No Emp# yet"}</div>
              {sub?<>
                <Badge color={ts.status==="approved"?"green":ts.status==="rejected"?"red":"accent"}>
                  {ts.status==="approved"?"✓ Approved":ts.status==="rejected"?"✗ Rejected":"● Submitted"}
                </Badge>
                {ts.status==="submitted"&&<div style={{color:C.muted,fontSize:11,marginTop:6}}>Click to review →</div>}
                {ts.status==="approved"&&<div style={{color:C.muted,fontSize:11,marginTop:6}}>Click to view →</div>}
              </>:<Badge color="amber">Pending</Badge>}
            </Card>
          );
        })}
      </div>

      {/* Detail panel */}
      {selected&&detail&&(()=>{
        const emp=employees.find(e=>e.id===selected);
        const ts=timesheets.find(t=>t.employee_id===selected);
        return(
          <Card solid ref={detailRef} style={{marginBottom:24,padding:24}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:16,flexWrap:"wrap",gap:10}}>
              <h3 style={{margin:0,color:C.text,fontWeight:900}}>{emp?.name} <span style={{color:C.gold,fontWeight:400,fontSize:14}}>#{emp?.emp_no}</span></h3>
              {ts?.status==="submitted"&&(
                <div style={{display:"flex",gap:8}}>
                  <Btn variant="green" small onClick={()=>handleApprove(ts.id)}>✓ Approve</Btn>
                  <Btn variant="danger" small onClick={()=>setShowReject(ts.id)}>✗ Reject</Btn>
                </div>
              )}
              {ts?.status==="approved"&&<Badge color="green">✓ Approved</Badge>}
              {ts?.status==="rejected"&&<Badge color="red">✗ Rejected</Badge>}
            </div>
            {(()=>{
              const totReg=detail.entries.reduce((s,e)=>s+(parseFloat(e.reg_hours)||0),0);
              const totOt=detail.entries.reduce((s,e)=>s+(parseFloat(e.ot_hours)||0),0);
              const totDt=detail.entries.reduce((s,e)=>s+(parseFloat(e.dt_hours)||0),0);
              const grand=totReg+totOt+totDt;
              return(
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:10,background:"rgba(8,4,4,0.88)",border:`1px solid ${C.border}`,borderRadius:8,padding:"10px 16px",marginBottom:16}}>
                  <span style={{color:C.muted,fontSize:11,fontWeight:700,letterSpacing:.6,textTransform:"uppercase"}}>Week Total</span>
                  <span style={{fontSize:13,color:C.text}}>
                    REG <strong style={{fontSize:15}}>{totReg}</strong>
                    <span style={{color:C.muted,margin:"0 8px"}}>·</span>
                    OT <strong style={{color:C.amber,fontSize:15}}>{totOt}</strong>
                    <span style={{color:C.muted,margin:"0 8px"}}>·</span>
                    DT <strong style={{color:C.red,fontSize:15}}>{totDt}</strong>
                    <span style={{color:C.muted,margin:"0 8px"}}>·</span>
                    <span style={{color:C.muted}}>Total</span> <strong style={{color:C.green,fontSize:15}}>{grand}</strong>
                  </span>
                </div>
              );
            })()}
            {DAYS.map(day=>{
              const dayEntries=detail.entries.filter(e=>e.day_name===day);
              const rep=detail.reports.find(r=>r.day_name===day);
              const hasHours=dayEntries.some(e=>e.reg_hours||e.ot_hours||e.dt_hours);
              if(!hasHours&&!rep?.report_text) return null;
              return(
                <div key={day} style={{borderBottom:`1px solid ${C.border}`,paddingBottom:12,marginBottom:12}}>
                  <div style={{fontWeight:700,color:C.accent,fontSize:13,marginBottom:6}}>
                    {day}{rep?.location&&<span style={{color:C.gold,marginLeft:10,fontSize:12}}>📍{rep.location}</span>}
                  </div>
                  {dayEntries.filter(e=>e.reg_hours||e.ot_hours||e.dt_hours).map(e=>{
                    const proj=projects.find(p=>p.id===e.project_id);
                    return(
                      <div key={e.id} style={{display:"flex",justifyContent:"space-between",fontSize:13,color:C.text,padding:"2px 0"}}>
                        <span><span style={{color:C.gold,fontWeight:700}}>{proj?.project_num}</span><span style={{color:C.muted,fontSize:11,margin:"0 4px"}}>·</span><span style={{color:C.muted,fontSize:11}}>{proj?.task_num}</span>{proj?.expense_type&&<><span style={{color:C.muted,fontSize:11,margin:"0 4px"}}>·</span><span style={{color:C.muted,fontSize:11}}>{proj?.expense_type}</span></>}<span style={{color:C.muted,fontSize:11,margin:"0 4px"}}>·</span><span style={{color:C.text,fontSize:12}}>{proj?.project_name}</span></span>
                        <span>REG <strong>{e.reg_hours}</strong> · OT <strong style={{color:C.amber}}>{e.ot_hours}</strong> · DT <strong style={{color:C.red}}>{e.dt_hours}</strong></span>
                      </div>
                    );
                  })}
                  {rep?.notes&&<p style={{color:C.muted,fontSize:12,margin:"6px 0 0"}}>📝 <span style={{color:C.amber,fontWeight:700}}>NOTES: </span>{rep.notes}</p>}
                  {rep?.report_text&&<div style={{background:"#0f0f0f",borderRadius:8,padding:"10px 12px",marginTop:8,fontSize:13,color:C.text,borderLeft:`3px solid ${C.accent}`}}><span style={{color:C.accent,fontSize:11,fontWeight:700}}>DAILY REPORT · </span>{rep.report_text}</div>}
                </div>
              );
            })}
          </Card>
        );
      })()}

      {/* Export panel */}
      {submitted.length>0&&(
        <Card solid style={{padding:24}}>
          <h3 style={{margin:"0 0 8px",color:C.text,fontSize:16,fontWeight:900}}>Export & Send</h3>
          <p style={{color:C.muted,fontSize:12,marginBottom:16}}>{settings?.download_on_export==="true"?"Downloads BIS_VDC_Timesheets and BIS_VDC_DailyReports for this week, archives":"Builds BIS_VDC_Timesheets and BIS_VDC_DailyReports for this week (no browser download — turn that on in Admin → Settings), archives"} a record copy per employee (plus one daily report copy) to Storage, <b>and emails</b> the timesheets workbook to Payroll Email and the daily report workbook to Manager Email (Admin → Settings) — each employee is also CC'd their own single-tab copy.</p>
          <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
            <Btn variant="primary" onClick={exportTimesheets}>↓ Export & Email Timesheets</Btn>
          </div>
          {status&&<div style={{marginTop:14,padding:"12px 16px",borderRadius:8,background:C.greenDim,color:C.green,fontSize:13}}>{status}</div>}
        </Card>
      )}
    </div>
  );
}

// ── Company Holidays (Admin → Holidays, added 2026-12-15) ─────────────────────────
// Yearly holiday list (company_holidays). Drives: the "Company Holiday" label on timesheets,
// the paid-holiday auto-fill, skipping the daily reminder, and Outlook invites to everyone.
function HolidaysTab({employees,projects,settings,setSettings,paySettings,flash}) {
  const [year,setYear]=useState(new Date().getFullYear());
  const [list,setList]=useState([]);
  const [loading,setLoading]=useState(true);
  const [newHol,setNewHol]=useState({holiday_date:"",name:""});
  const [edit,setEdit]=useState(null);
  const [busy,setBusy]=useState(false);
  const [msg,setMsg]=useState("");

  useEffect(()=>{ load(); },[year]);
  const load=async()=>{
    setLoading(true);
    const {data,error}=await supabase.from("company_holidays").select("*").gte("holiday_date",`${year}-01-01`).lte("holiday_date",`${year}-12-31`).order("holiday_date");
    if(error) setMsg("⚠ Could not load holidays: "+error.message);
    setList(data||[]); setLoading(false);
  };

  const holProj=holidayProjectOf(projects,settings);
  const paidMissingCode=employees.filter(e=>paySettings[e.id]?.paid_holidays&&!(holProj&&holProj.employee_projects?.some(ep=>ep.employee_id===e.id)));
  const fmtHol=ds=>new Date(`${ds}T12:00:00`).toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric",year:"numeric"});

  const setHolidayCode=async id=>{
    const {error}=await supabase.from("app_settings").upsert({key:"holiday_project_id",value:id},{onConflict:"key"});
    if(error){flash("Save error: "+error.message);return;}
    setSettings(p=>({...p,holiday_project_id:id})); flash("Holiday charge code saved!");
  };

  const callInvites=async(hol,cancel=false)=>{
    const{data:{session}}=await supabase.auth.getSession();
    const r=await fetch("/api/holiday-invites",{method:"POST",headers:{Authorization:`Bearer ${session?.access_token}`,"Content-Type":"application/json"},body:JSON.stringify({holidayId:hol.id,cancel})});
    const out=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(out.error||`HTTP ${r.status}`);
    return out;
  };

  const sendInvites=async hols=>{
    setBusy(true);
    const lines=[];
    for(const h of hols){
      setMsg(`Sending invites for ${h.name}…`);
      try{
        const out=await callInvites(h);
        const failed=(out.results||[]).filter(x=>!x.ok);
        lines.push(`${h.name}: sent to ${out.sent} of ${out.total}${failed.length?` (failed: ${failed.map(f=>f.to).join(", ")})`:""}`);
      }catch(e){ lines.push(`${h.name}: failed (${e.message})`); }
    }
    setMsg(lines.join(" · ")); setBusy(false); load();
  };

  const addHoliday=async()=>{
    if(!newHol.holiday_date||!newHol.name.trim()) return;
    const {error}=await supabase.from("company_holidays").insert({holiday_date:newHol.holiday_date,name:newHol.name.trim()});
    if(error){setMsg("⚠ "+(error.code==="23505"?"There's already a holiday on that date.":error.message));return;}
    const y=parseInt(newHol.holiday_date.slice(0,4),10);
    setNewHol({holiday_date:"",name:""}); setMsg("");
    if(y!==year) setYear(y); else load();
  };

  const saveEdit=async()=>{
    const {id,holiday_date,name,invites_sent_at}=edit;
    if(!holiday_date||!name.trim()) return;
    const {error}=await supabase.from("company_holidays").update({holiday_date,name:name.trim()}).eq("id",id);
    if(error){setMsg("⚠ "+(error.code==="23505"?"There's already a holiday on that date.":error.message));return;}
    setEdit(null);
    if(invites_sent_at&&window.confirm("Invites already went out for this holiday. Send updated invites now? (Accepted events update in place.)")){
      await sendInvites([{id,name:name.trim()}]);
    } else load();
  };

  const removeHoliday=async h=>{
    if(h.invites_sent_at){
      if(!window.confirm(`Remove ${h.name}? Invites already went out, so everyone will get a cancellation that removes it from their calendar.`)) return;
      setBusy(true); setMsg(`Sending cancellations for ${h.name}…`);
      try{ await callInvites(h,true); }
      catch(e){ setBusy(false); setMsg(`⚠ Cancellations failed (${e.message}). Holiday not removed.`); return; }
      setBusy(false);
    } else if(!window.confirm(`Remove ${h.name}?`)) return;
    const {error}=await supabase.from("company_holidays").delete().eq("id",h.id);
    if(error){setMsg("⚠ "+error.message);return;}
    setMsg(`${h.name} removed.`); load();
  };

  const unsent=list.filter(h=>!h.invites_sent_at);
  const label={color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5};
  return(
    <div>
      <Card solid style={{padding:18,marginBottom:16}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:10,marginBottom:14}}>
          <div style={{display:"flex",alignItems:"center",gap:8}}>
            <button onClick={()=>setYear(y=>y-1)} style={{background:"none",border:`1px solid ${C.border}`,borderRadius:6,color:C.muted,cursor:"pointer",padding:"2px 10px",fontSize:14}}>‹</button>
            <span style={{color:C.text,fontWeight:900,fontSize:18}}>{year} Company Holidays</span>
            <button onClick={()=>setYear(y=>y+1)} style={{background:"none",border:`1px solid ${C.border}`,borderRadius:6,color:C.muted,cursor:"pointer",padding:"2px 10px",fontSize:14}}>›</button>
          </div>
          <Btn small onClick={()=>sendInvites(unsent)} disabled={busy||!unsent.length}>📧 Send Calendar Invites{unsent.length?` (${unsent.length} unsent)`:""}</Btn>
        </div>
        <p style={{color:C.muted,fontSize:12,margin:"0 0 14px",lineHeight:1.5}}>
          Everyone gets each holiday as an all-day Out of Office invite, and nobody gets the daily reminder that day.
          Employees marked <b>Paid holidays</b> (Admin → Team) also get {HOLIDAY_HOURS} hrs filled in on the Holiday code. Everyone's empty daily report for the day is filled with "Company Holiday – &lt;name&gt;".
        </p>
        {msg&&<div style={{marginBottom:14,padding:"10px 14px",borderRadius:8,fontSize:13,background:msg.startsWith("⚠")||msg.includes("failed")?C.redDim:C.greenDim,color:msg.startsWith("⚠")||msg.includes("failed")?C.red:C.green}}>{msg}</div>}
        {loading?<div style={{color:C.muted,fontSize:13}}>Loading…</div>:!list.length?<div style={{color:C.muted,fontSize:13,marginBottom:8}}>No holidays entered for {year} yet.</div>:list.map(h=>(
          edit?.id===h.id?(
            <div key={h.id} style={{display:"grid",gridTemplateColumns:"160px 1fr auto",gap:8,alignItems:"center",padding:"8px 0",borderBottom:`1px solid ${C.border}`}}>
              <Input type="date" value={edit.holiday_date} onChange={v=>setEdit(p=>({...p,holiday_date:v}))}/>
              <Input value={edit.name} onChange={v=>setEdit(p=>({...p,name:v}))}/>
              <div style={{display:"flex",gap:6}}><Btn variant="green" small onClick={saveEdit} disabled={busy}>Save</Btn><Btn variant="ghost" small onClick={()=>setEdit(null)}>Cancel</Btn></div>
            </div>
          ):(
            <div key={h.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap",padding:"10px 0",borderBottom:`1px solid ${C.border}`,fontSize:13}}>
              <div>
                <span style={{color:C.gold,fontWeight:700,display:"inline-block",minWidth:130}}>{fmtHol(h.holiday_date)}</span>
                <span style={{color:C.text,fontWeight:700}}>{h.name}</span>
              </div>
              <div style={{display:"flex",alignItems:"center",gap:6}}>
                {h.invites_sent_at?<Badge color="green">✓ Invites sent {new Date(h.invites_sent_at).toLocaleDateString("en-US",{month:"numeric",day:"numeric"})}</Badge>:<Badge color="amber">Not sent</Badge>}
                <Btn variant="ghost" small onClick={()=>sendInvites([h])} disabled={busy}>{h.invites_sent_at?"Resend":"Send"}</Btn>
                <Btn variant="ghost" small onClick={()=>setEdit({...h})} disabled={busy}>✏</Btn>
                <Btn variant="danger" small onClick={()=>removeHoliday(h)} disabled={busy}>Remove</Btn>
              </div>
            </div>
          )
        ))}
        <div style={{display:"grid",gridTemplateColumns:"160px 1fr auto",gap:8,alignItems:"end",marginTop:14}}>
          <div><label style={label}>DATE OBSERVED</label><Input type="date" value={newHol.holiday_date} onChange={v=>setNewHol(p=>({...p,holiday_date:v}))}/></div>
          <div><label style={label}>HOLIDAY</label><Input value={newHol.name} onChange={v=>setNewHol(p=>({...p,name:v}))} placeholder="e.g. Independence Day (observed)"/></div>
          <Btn small onClick={addHoliday} disabled={!newHol.holiday_date||!newHol.name.trim()}>+ Add</Btn>
        </div>
      </Card>
      <Card solid style={{padding:18}}>
        <label style={label}>HOLIDAY CHARGE CODE</label>
        <Select value={holProj?.id||""} onChange={setHolidayCode} style={{width:"100%"}}>
          <option value="">— Select the Holiday project —</option>
          {projects.map(p=><option key={p.id} value={p.id}>{p.project_num} · {p.task_num} · {p.project_name||""}</option>)}
        </Select>
        <p style={{color:C.muted,fontSize:11,marginTop:6}}>Paid-holiday hours go on this code ({HOLIDAY_HOURS} hrs REG per holiday).</p>
        {paidMissingCode.length>0&&<p style={{color:C.amber,fontSize:12,marginTop:8}}>⚠ Not assigned to the Holiday code, so their holiday hours can't fill in: {paidMissingCode.map(e=>e.name).join(", ")}. Assign it in Admin → Team.</p>}
      </Card>
    </div>
  );
}

// ── Admin Console ─────────────────────────────────────────────────────────────
function AdminConsole({employees,setEmployees,projects,setProjects,settings,setSettings,currentUser}) {
  const [tab,setTab]=useState("team");
  const [saved,setSaved]=useState("");
  const [newEmpEmail,setNewEmpEmail]=useState("");
  const [newEmpName,setNewEmpName]=useState("");
  const [newEmpNo,setNewEmpNo]=useState("");
  const [newEmpRole,setNewEmpRole]=useState("");
  const [newProj,setNewProj]=useState({project_num:"",task_num:"",expense_type:"",ocip:"",project_name:""});
  const [editEmp,setEditEmp]=useState(null);
  const [editProj,setEditProj]=useState(null);
  const [settingsForm,setSettingsForm]=useState({...settings,locations:(settings?.locations||DEFAULT_LOCATIONS)});
  const [newLocation,setNewLocation]=useState("");
  const [ptoAll,setPtoAll]=useState([]);
  const [attendance,setAttendance]=useState([]);
  const [newIncident,setNewIncident]=useState({employee_id:"",incident_date:"",type:"Absence",notified:false,minutes_late:"",note:""});
  const [reportFrom,setReportFrom]=useState(toDateStr(new Date(Date.now()-90*86400000)));
  const [reportTo,setReportTo]=useState(toDateStr(new Date()));
  const [reportEmp,setReportEmp]=useState("");
  const [paySettings,setPaySettings]=useState({}); // user_id -> {paid_holidays} (manager-only table, spec 5.14)

  useEffect(()=>{ loadPaySettings(); },[]);
  useEffect(()=>{ if(tab==="pto") loadPTO(); },[tab]);

  const loadPaySettings=async()=>{
    const {data,error}=await supabase.from("employee_pay_settings").select("user_id,paid_holidays");
    if(error){flash("Pay settings load error: "+error.message);return;}
    setPaySettings(Object.fromEntries((data||[]).map(r=>[r.user_id,r])));
  };
  useEffect(()=>{ if(tab==="attendance") loadAttendance(); },[tab]);

  const loadPTO=async()=>{
    const {data}=await supabase.from("pto_requests").select("*,profiles(name)").order("start_date",{ascending:false}).limit(100);
    setPtoAll(data||[]);
  };

  const loadAttendance=async()=>{
    const {data,error}=await supabase.from("attendance_incidents").select("*,profiles!attendance_incidents_employee_id_fkey(name)").order("incident_date",{ascending:false});
    if(error){flash("Load error: "+error.message);return;}
    setAttendance(data||[]);
  };

  const logIncident=async()=>{
    if(!newIncident.employee_id||!newIncident.incident_date) return;
    const {error}=await supabase.from("attendance_incidents").insert({
      employee_id:newIncident.employee_id,
      incident_date:newIncident.incident_date,
      type:newIncident.type,
      notified:!!newIncident.notified,
      minutes_late:newIncident.type==="Tardy"?(parseFloat(newIncident.minutes_late)||null):null,
      note:newIncident.note.trim()||null,
      logged_by:currentUser?.id||null
    });
    if(error){flash("Save error: "+error.message);return;}
    setNewIncident({employee_id:"",incident_date:"",type:"Absence",notified:false,minutes_late:"",note:""});
    flash("Incident logged!");
    loadAttendance();
  };

  const removeIncident=async id=>{
    if(!window.confirm("Remove this attendance record?")) return;
    await supabase.from("attendance_incidents").delete().eq("id",id);
    setAttendance(p=>p.filter(a=>a.id!==id));
    flash("Record removed.");
  };

  const exportAttendanceReport=async()=>{
    const ExcelJS=window.ExcelJS;
    if(!ExcelJS){flash("Excel library not loaded. Please refresh and try again.");return;}
    const rows=attendance.filter(a=>a.incident_date>=reportFrom&&a.incident_date<=reportTo&&(!reportEmp||a.employee_id===reportEmp));
    if(!rows.length){flash("No incidents in that range to export.");return;}
    const wb=new ExcelJS.Workbook();
    const ws=wb.addWorksheet("Attendance Report");
    ws.columns=[{width:22},{width:12},{width:12},{width:10},{width:10},{width:10},{width:40},{width:18}];
    ws.addRow(["EMPLOYEE","EMP #","DATE","TYPE","NOTIFIED","MIN LATE","NOTE","LOGGED BY"]).font={bold:true};
    rows.sort((a,b)=>a.incident_date<b.incident_date?1:-1).forEach(a=>{
      const emp=employees.find(e=>e.id===a.employee_id)||{};
      const logger=employees.find(e=>e.id===a.logged_by)||{};
      ws.addRow([emp.name||a.profiles?.name||"",emp.emp_no||"",a.incident_date,a.type,a.notified?"Yes":"No",a.type==="Tardy"?(a.minutes_late||""):"",a.note||"",logger.name||""]);
    });
    const buf=await wb.xlsx.writeBuffer();
    downloadWorkbook(buf,`BIS_VDC_Attendance_${reportFrom}_to_${reportTo}.xlsx`);
    flash("Attendance report exported!");
  };

  const flash=msg=>{setSaved(msg);setTimeout(()=>setSaved(""),2500);};

  const inviteEmployee=async()=>{
    if(!newEmpEmail.trim()||!newEmpName.trim()) return;
    // Create user in Supabase auth via admin (we'll upsert profile; they sign up themselves)
    // For now, create profile record — they'll link when they sign up with same email
    const {data:existing}=await supabase.from("profiles").select("id").eq("email",newEmpEmail).single();
    if(!existing){
      await supabase.from("profiles").insert({id:uid(),name:newEmpName.trim(),emp_no:newEmpNo.trim(),role:newEmpRole.trim()||"employee",is_manager:false,email:newEmpEmail.trim()});
    }
    setNewEmpEmail("");setNewEmpName("");setNewEmpNo("");setNewEmpRole("");
    flash("Employee added! They can sign up with that email.");
    const {data}=await supabase.from("profiles").select("*");
    setEmployees(data||[]);
  };

  const removeEmployee=async id=>{
    if(!window.confirm("Remove this employee?")) return;
    await supabase.from("profiles").delete().eq("id",id);
    setEmployees(p=>p.filter(e=>e.id!==id));
    flash("Employee removed.");
  };

  const saveEmpEdit=async()=>{
    const {error}=await supabase.from("profiles").update({
      name:editEmp.name,
      emp_no:editEmp.emp_no||null,
      role:editEmp.role,
      is_manager:!!editEmp.is_manager,
      default_location:editEmp.default_location||null,
      timesheet_file_location:editEmp.timesheet_file_location||null
    }).eq("id",editEmp.id);
    if(error){flash("Save error: "+error.message);return;}
    const paid=!!editEmp.paid_holidays;
    if(paid!==!!paySettings[editEmp.id]?.paid_holidays){
      const {error:payErr}=await supabase.from("employee_pay_settings").upsert({user_id:editEmp.id,paid_holidays:paid,updated_at:new Date().toISOString()},{onConflict:"user_id"});
      if(payErr){flash("Paid holidays not saved: "+payErr.message);return;}
      setPaySettings(p=>({...p,[editEmp.id]:{user_id:editEmp.id,paid_holidays:paid}}));
    }
    const {paid_holidays:_ph,...empFields}=editEmp;
    setEmployees(p=>p.map(e=>e.id===editEmp.id?{...e,...empFields}:e));
    setEditEmp(null); flash("Employee updated!");
  };

  const toggleEmpProject=async(empId,projId,assigned)=>{
    if(assigned){
      await supabase.from("employee_projects").delete().eq("employee_id",empId).eq("project_id",projId);
    } else {
      await supabase.from("employee_projects").insert({employee_id:empId,project_id:projId});
    }
    const {data}=await supabase.from("projects").select("*,employee_projects(employee_id)");
    setProjects((data||[]).map(p=>({...p,assigned:p.employee_projects?.some(ep=>ep.employee_id===currentUser?.id)})));
  };

  const addProject=async()=>{
    if(!newProj.project_num.trim()) return;
    const {data}=await supabase.from("projects").insert(newProj).select().single();
    if(data){ setProjects(p=>[...p,{...data,assigned:true}]); setNewProj({project_num:"",task_num:"",expense_type:"",ocip:"",project_name:""}); flash("Project added!"); }
  };

  const removeProject=async id=>{
    if(!window.confirm("Remove this project?")) return;
    await supabase.from("projects").delete().eq("id",id);
    setProjects(p=>p.filter(x=>x.id!==id)); flash("Project removed.");
  };

  const saveProjEdit=async()=>{
    const {id,project_name,project_num,task_num,description,active}=editProj;
    const {error}=await supabase.from("projects").update({project_name,project_num,task_num,description,active}).eq("id",id);
    if(error){flash("Save error: "+error.message);return;}
    setProjects(p=>p.map(x=>x.id===id?{...x,...editProj}:x));
    setEditProj(null); flash("Project updated!");
  };

  const saveSettings=async()=>{
    // holiday_project_id is saved by the Holidays tab; skip it here so a stale copy can't overwrite it
    const pairs=Object.entries(settingsForm).filter(([k])=>k!=="locations"&&k!=="holiday_project_id");
    for(const [key,value] of pairs){
      await supabase.from("app_settings").upsert({key,value:String(value)},{onConflict:"key"});
    }
    setSettings(p=>({...settingsForm,holiday_project_id:p.holiday_project_id})); flash("Settings saved!");
  };

  const addLocation=()=>{
    if(!newLocation.trim()) return;
    const locs=settingsForm.locations||DEFAULT_LOCATIONS;
    if(!locs.includes(newLocation.trim())) setSettingsForm(p=>({...p,locations:[...locs,newLocation.trim()]}));
    setNewLocation("");
  };
  const removeLocation=loc=>setSettingsForm(p=>({...p,locations:(p.locations||[]).filter(l=>l!==loc)}));

  const tabs=[{id:"team",label:"👥 Team"},{id:"projects",label:"📋 Projects"},{id:"locations",label:"📍 Locations"},{id:"pto",label:"📅 Time Off Requests"},{id:"attendance",label:"🚫 Attendance"},{id:"holidays",label:"🎉 Holidays"},{id:"settings",label:"⚙ Settings"}];

  return(
    <>
    <style>{`
      #attendance-print-area{display:none;}
      @media print{
        body *{visibility:hidden;}
        #attendance-print-area,#attendance-print-area *{visibility:visible;}
        #attendance-print-area{display:block;position:absolute;top:0;left:0;width:100%;padding:24px;background:#fff;color:#000;}
      }
    `}</style>
    <div style={{maxWidth:780,margin:"0 auto",position:"relative",zIndex:1}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:16,flexWrap:"wrap",gap:12,position:"sticky",top:113,zIndex:40,background:"rgba(8,4,4,0.88)",padding:"10px 16px",borderRadius:10,border:`1px solid ${C.border}`}}>
        <div style={{display:"flex",alignItems:"center",gap:12}}>
          <div style={{width:36,height:36,background:`linear-gradient(135deg,${C.accent},${C.gold})`,borderRadius:8,display:"flex",alignItems:"center",justifyContent:"center",fontSize:18}}>🔧</div>
          <div>
            <h2 style={{margin:0,color:C.text,fontSize:22,fontWeight:900}}>Admin Console</h2>
            <p style={{margin:0,color:C.muted,fontSize:12}}>Manage team, projects, locations & settings</p>
          </div>
        </div>
        {saved&&<Badge color="green">✓ {saved}</Badge>}
      </div>
      <div style={{display:"flex",gap:0,borderBottom:`1px solid ${C.border}`,marginBottom:24,background:"rgba(8,4,4,0.88)",borderRadius:8,padding:"0 8px"}}>
        {tabs.map(t=>(
          <button key={t.id} onClick={()=>setTab(t.id)} style={{background:"none",border:"none",borderBottom:`3px solid ${tab===t.id?C.accent:"transparent"}`,color:tab===t.id?C.accent:C.muted,cursor:"pointer",fontFamily:"inherit",fontWeight:700,fontSize:13,padding:"12px 16px",transition:"color .15s"}}>{t.label}</button>
        ))}
      </div>

      {tab==="holidays"&&<HolidaysTab employees={employees} projects={projects} settings={settings} setSettings={setSettings} paySettings={paySettings} flash={flash}/>}

      {/* TEAM */}
      {tab==="team"&&(
        <div>
          {employees.map(emp=>(
            <Card solid key={emp.id} style={{marginBottom:10,overflow:"hidden"}}>
              {editEmp?.id===emp.id?(
                <div style={{padding:18}}>
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:10,marginBottom:14}}>
                    <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>NAME</label><Input value={editEmp.name||""} onChange={v=>setEditEmp(p=>({...p,name:v}))}/></div>
                    <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>EMPLOYEE NO.</label><Input value={editEmp.emp_no||""} onChange={v=>setEditEmp(p=>({...p,emp_no:v}))}/></div>
                    <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>ROLE</label><Input value={editEmp.role||""} onChange={v=>setEditEmp(p=>({...p,role:v}))}/></div>
                  </div>
                  <div style={{marginBottom:12}}>
                    <label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:8}}>ASSIGNED PROJECTS</label>
                    <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
                      {projects.map(proj=>{
                        const assigned=proj.employee_projects?.some(ep=>ep.employee_id===emp.id);
                        return <button key={proj.id} onClick={()=>toggleEmpProject(emp.id,proj.id,assigned)}
                          style={{background:assigned?C.accentDim:"#0f0f0f",border:`1px solid ${assigned?C.accent:C.border}`,borderRadius:8,color:assigned?C.accent:C.muted,cursor:"pointer",fontFamily:"inherit",fontSize:12,padding:"5px 12px"}}>
                          {assigned?"✓ ":""}{proj.project_name||proj.project_num}
                        </button>;
                      })}
                    </div>
                  </div>
                  <div style={{marginBottom:12}}>
                    <label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:8}}>DEFAULT LOCATION</label>
                    <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
                      {(settingsForm.locations||DEFAULT_LOCATIONS).map(loc=>{
                        const selected=(editEmp.default_location||"")=== loc;
                        return <button key={loc} onClick={()=>setEditEmp(p=>({...p,default_location:selected?"":loc}))}
                          style={{background:selected?C.goldDim:"#0f0f0f",border:`1px solid ${selected?C.gold:C.border}`,borderRadius:8,color:selected?C.gold:C.muted,cursor:"pointer",fontFamily:"inherit",fontSize:12,padding:"5px 12px"}}>
                          {selected?"📍 ":""}{loc}
                        </button>;
                      })}
                    </div>
                    <p style={{color:C.muted,fontSize:11,marginTop:6}}>Sets the pre-filled location on this employee's timesheet each day.</p>
                  </div>
                  <div style={{marginBottom:12}}>
                    <label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>TIMESHEET FILE LOCATION</label>
                    <Input value={editEmp.timesheet_file_location||""} onChange={v=>setEditEmp(p=>({...p,timesheet_file_location:v}))} placeholder="e.g. VDC/Timesheets/Barron_Jose"/>
                    {looksLikeLocalPath(editEmp.timesheet_file_location)?(
                      <p style={{color:C.amber,fontSize:11,marginTop:6}}>⚠ This looks like a computer file path, not a Storage folder name. Use a short path like <b>VDC/Timesheets/Barron_Jose</b> — not a Windows/OneDrive path.</p>
                    ):(
                      <p style={{color:C.muted,fontSize:11,marginTop:6}}>Storage folder this employee's weekly timesheet record is archived to on export.</p>
                    )}
                  </div>
                  <label style={{display:"flex",alignItems:"center",gap:8,color:C.muted,fontSize:13,cursor:"pointer",marginBottom:12}}>
                    <input type="checkbox" checked={!!editEmp.is_manager} onChange={e=>setEditEmp(p=>({...p,is_manager:e.target.checked}))} style={{width:16,height:16}}/>
                    Manager access (can see all timesheets & approve)
                  </label>
                  <label style={{display:"flex",alignItems:"center",gap:8,color:C.muted,fontSize:13,cursor:"pointer",marginBottom:12}}>
                    <input type="checkbox" checked={!!editEmp.paid_holidays} onChange={e=>setEditEmp(p=>({...p,paid_holidays:e.target.checked}))} style={{width:16,height:16}}/>
                    Paid holidays (auto-fills {HOLIDAY_HOURS} hrs on the Holiday code for each company holiday)
                  </label>
                  <div style={{display:"flex",gap:10}}><Btn variant="green" small onClick={saveEmpEdit}>Save</Btn><Btn variant="ghost" small onClick={()=>setEditEmp(null)}>Cancel</Btn></div>
                </div>
              ):(
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"14px 18px",flexWrap:"wrap",gap:10,background:"rgba(8,4,4,0.88)",borderRadius:8,marginBottom:4}}>
                  <div style={{display:"flex",alignItems:"center",gap:12}}>
                    <div style={{width:38,height:38,background:C.accentDim,borderRadius:10,display:"flex",alignItems:"center",justifyContent:"center",fontWeight:900,color:C.accent,fontSize:13}}>{(emp.name||"?").split(" ").map(x=>x[0]).join("").slice(0,2)}</div>
                    <div>
                      <div style={{fontWeight:800,color:C.text,fontSize:14}}>{emp.name}</div>
                      <div style={{color:C.muted,fontSize:12}}>{emp.role} · <span style={{color:emp.emp_no?C.gold:C.amber}}>{emp.emp_no||"No Emp# yet"}</span>{emp.is_manager&&<span style={{color:C.purple,marginLeft:8,fontSize:11}}>● Manager</span>}{paySettings[emp.id]?.paid_holidays&&<span style={{color:C.green,marginLeft:8,fontSize:11}}>● Paid holidays</span>}</div>
                    </div>
                  </div>
                  <div style={{display:"flex",gap:8}}><Btn variant="ghost" small onClick={()=>setEditEmp({...emp,paid_holidays:!!paySettings[emp.id]?.paid_holidays})}>✏ Edit</Btn><Btn variant="danger" small onClick={()=>removeEmployee(emp.id)}>Remove</Btn></div>
                </div>
              )}
            </Card>
          ))}
          <Card style={{padding:20,marginTop:8,border:`2px dashed ${C.border}`}}>
            <SectionHead>Add Team Member</SectionHead>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr 1fr",gap:10,marginBottom:12}}>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>FULL NAME *</label><Input value={newEmpName} onChange={setNewEmpName} placeholder="First Last"/></div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>EMAIL *</label><Input value={newEmpEmail} onChange={setNewEmpEmail} placeholder="email@company.com" type="email"/></div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>EMPLOYEE NO.</label><Input value={newEmpNo} onChange={setNewEmpNo} placeholder="e.g. HAN4127"/></div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>ROLE</label><Input value={newEmpRole} onChange={setNewEmpRole} placeholder="Team Member"/></div>
            </div>
            <Btn variant="primary" onClick={inviteEmployee} disabled={!newEmpName.trim()||!newEmpEmail.trim()}>+ Add Team Member</Btn>
          </Card>
        </div>
      )}

      {/* PROJECTS */}
      {tab==="projects"&&(
        <div>
          {projects.map(proj=>(
            <Card key={proj.id} style={{marginBottom:10,overflow:"hidden"}}>
              {editProj?.id===proj.id?(
                <div style={{padding:16,background:"rgba(8,4,4,0.88)",borderRadius:8}}>
                  <div style={{display:"grid",gridTemplateColumns:"2fr 1fr 1fr 1fr 1fr",gap:10,marginBottom:12}}>
                    <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>PROJECT NAME</label><Input value={editProj.project_name||""} onChange={v=>setEditProj(p=>({...p,project_name:v}))}/></div>
                    <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>PROJECT #</label><Input value={editProj.project_num||""} onChange={v=>setEditProj(p=>({...p,project_num:v}))}/></div>
                    <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>TASK #</label><Input value={editProj.task_num||""} onChange={v=>setEditProj(p=>({...p,task_num:v}))}/></div>
                    <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>EXPENSE TYPE</label><Input value={editProj.expense_type||""} onChange={v=>setEditProj(p=>({...p,expense_type:v}))}/></div>
                    <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>OCIP</label><Input value={editProj.ocip||""} onChange={v=>setEditProj(p=>({...p,ocip:v}))}/></div>
                  </div>
                  <div style={{display:"flex",gap:10}}><Btn variant="green" small onClick={saveProjEdit}>Save</Btn><Btn variant="ghost" small onClick={()=>setEditProj(null)}>Cancel</Btn></div>
                </div>
              ):(
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"14px 18px",flexWrap:"wrap",gap:10,background:"rgba(8,4,4,0.88)",borderRadius:8,marginBottom:4}}>
                  <div style={{display:"flex",gap:16,alignItems:"center",flexWrap:"wrap"}}>
                    {proj.project_name&&<span style={{color:C.gold,fontWeight:800}}>{proj.project_name}</span>}
                    <span style={{color:C.accent,fontWeight:700}}>{proj.project_num}</span>
                    <span style={{color:C.muted,fontSize:12}}>Task: <strong style={{color:C.text}}>{proj.task_num}</strong></span>
                    {proj.expense_type&&<span style={{color:C.muted,fontSize:12}}>Exp: <strong style={{color:C.text}}>{proj.expense_type}</strong></span>}
                  </div>
                  <div style={{display:"flex",gap:8}}><Btn variant="ghost" small onClick={()=>setEditProj({...proj})}>✏ Edit</Btn><Btn variant="danger" small onClick={()=>removeProject(proj.id)}>Remove</Btn></div>
                </div>
              )}
            </Card>
          ))}
          <Card style={{padding:20,marginTop:8,border:`2px dashed ${C.border}`}}>
            <SectionHead>Add New Project Code</SectionHead>
            <div style={{display:"grid",gridTemplateColumns:"2fr 1fr 1fr 1fr 1fr",gap:10,marginBottom:12}}>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>PROJECT NAME</label><Input value={newProj.project_name} onChange={v=>setNewProj(p=>({...p,project_name:v}))} placeholder="e.g. Q-Cells Ingot"/></div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>PROJECT # *</label><Input value={newProj.project_num} onChange={v=>setNewProj(p=>({...p,project_num:v}))} placeholder="10-11-6010"/></div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>TASK #</label><Input value={newProj.task_num} onChange={v=>setNewProj(p=>({...p,task_num:v}))} placeholder="OH"/></div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>EXPENSE TYPE</label><Input value={newProj.expense_type} onChange={v=>setNewProj(p=>({...p,expense_type:v}))} placeholder="486"/></div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>OCIP</label><Input value={newProj.ocip} onChange={v=>setNewProj(p=>({...p,ocip:v}))} placeholder="sm1 cusw"/></div>
            </div>
            <Btn variant="primary" onClick={addProject} disabled={!newProj.project_num.trim()}>+ Add Project</Btn>
          </Card>
        </div>
      )}

      {/* LOCATIONS */}
      {tab==="locations"&&(
        <div style={{maxWidth:500}}>
          <Card solid style={{padding:20,marginBottom:16}}>
            <SectionHead>Location List</SectionHead>
            {(settingsForm.locations||DEFAULT_LOCATIONS).map(loc=>(
              <div key={loc} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 14px",background:"rgba(8,4,4,0.88)",borderRadius:8,marginBottom:8,border:`1px solid ${C.border}`}}>
                <span style={{color:C.text,fontWeight:600}}>📍 {loc}</span>
                <Btn variant="danger" small onClick={()=>removeLocation(loc)}>Remove</Btn>
              </div>
            ))}
            <div style={{display:"flex",gap:10,marginTop:14}}>
              <Input value={newLocation} onChange={setNewLocation} placeholder="Add new location…" style={{flex:1}}/>
              <Btn variant="primary" onClick={addLocation} disabled={!newLocation.trim()}>Add</Btn>
            </div>
          </Card>
          <Btn variant="gold" onClick={saveSettings}>Save Locations</Btn>
        </div>
      )}

      {/* TIME OFF REQUESTS (log only; PTO balances live in isolved) */}
      {tab==="pto"&&(
        <div>
          <Card solid style={{padding:20}}>
            <SectionHead>All Time Off Requests</SectionHead>
            {ptoAll.length===0&&<p style={{color:C.muted,fontSize:13}}>No requests yet.</p>}
            {ptoAll.map(req=>(
              <div key={req.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 0",borderBottom:`1px solid ${C.border}`,gap:12,flexWrap:"wrap",fontSize:13}}>
                <div>
                  <span style={{color:C.text,fontWeight:700}}>{req.profiles?.name}</span>
                  <span style={{color:C.gold,marginLeft:10}}>{req.request_type}</span>
                  <span style={{color:C.muted,marginLeft:10}}>{req.start_date} → {req.end_date}</span>
                  {req.hours&&<span style={{color:C.muted,marginLeft:8,fontSize:12}}>· {req.hours} hrs</span>}
                  {req.reason&&<span style={{color:C.muted,marginLeft:8,fontSize:12}}>· {req.reason}</span>}
                </div>
                <Badge color={req.status==="approved"?"green":req.status==="rejected"?"red":"amber"}>
                  {req.status.charAt(0).toUpperCase()+req.status.slice(1)}
                </Badge>
              </div>
            ))}
          </Card>
        </div>
      )}

      {/* ATTENDANCE */}
      {tab==="attendance"&&(
        <div>
          <Card solid style={{padding:20,marginBottom:16}}>
            <SectionHead>Attendance Report</SectionHead>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:10,marginBottom:14}}>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>FROM</label>
                <Input type="date" value={reportFrom} onChange={setReportFrom}/>
              </div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>TO</label>
                <Input type="date" value={reportTo} onChange={setReportTo}/>
              </div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>EMPLOYEE</label>
                <Select value={reportEmp} onChange={setReportEmp} style={{width:"100%"}}>
                  <option value="">All Employees</option>
                  {employees.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}
                </Select>
              </div>
            </div>
            <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
              <Btn variant="gold" onClick={exportAttendanceReport}>↓ Export to Excel</Btn>
              <Btn variant="ghost" onClick={()=>window.print()} disabled={!reportEmp}>🖨 Print Employee Summary</Btn>
            </div>
            {!reportEmp&&<p style={{color:C.muted,fontSize:11,marginTop:8}}>Select a specific employee above to enable the printable summary. Excel export works for All Employees or one.</p>}
            {reportEmp&&(()=>{
              const emp=employees.find(e=>e.id===reportEmp)||{};
              const rows=attendance.filter(a=>a.employee_id===reportEmp&&a.incident_date>=reportFrom&&a.incident_date<=reportTo).sort((a,b)=>a.incident_date<b.incident_date?1:-1);
              const absences=rows.filter(a=>a.type==="Absence").length;
              const tardies=rows.filter(a=>a.type==="Tardy").length;
              const noCall=rows.filter(a=>!a.notified).length;
              return(
                <>
                  <div style={{background:"#0f0f0f",border:`1px solid ${C.border}`,borderRadius:8,padding:"10px 14px",marginTop:14,fontSize:12,color:C.muted}}>
                    Preview for <span style={{color:C.text,fontWeight:700}}>{emp.name}</span>, {reportFrom} to {reportTo}: <span style={{color:C.text}}>{absences} absence(s), {tardies} tardy(ies), {noCall} no-call(s)</span>.
                  </div>
                  <div id="attendance-print-area">
                    <div style={{fontFamily:"'DM Sans',system-ui,sans-serif",color:"#000"}}>
                      <h2 style={{margin:"0 0 4px",fontSize:20}}>Attendance Record</h2>
                      <p style={{margin:"0 0 16px",fontSize:13,color:"#333"}}>{settings?.company_name||"Beard Integrated Systems"} — VDC/BIM Department</p>
                      <table style={{width:"100%",borderCollapse:"collapse",marginBottom:16,fontSize:12}}>
                        <tbody>
                          <tr><td style={{fontWeight:700,padding:"3px 8px 3px 0"}}>Employee:</td><td style={{padding:"3px 0"}}>{emp.name} {emp.emp_no?`(${emp.emp_no})`:""}</td></tr>
                          <tr><td style={{fontWeight:700,padding:"3px 8px 3px 0"}}>Period:</td><td style={{padding:"3px 0"}}>{reportFrom} to {reportTo}</td></tr>
                          <tr><td style={{fontWeight:700,padding:"3px 8px 3px 0"}}>Summary:</td><td style={{padding:"3px 0"}}>{absences} absence(s), {tardies} tardy(ies), {noCall} no-call(s)</td></tr>
                          <tr><td style={{fontWeight:700,padding:"3px 8px 3px 0"}}>Prepared by:</td><td style={{padding:"3px 0"}}>{settings?.supervisor||""}</td></tr>
                          <tr><td style={{fontWeight:700,padding:"3px 8px 3px 0"}}>Date printed:</td><td style={{padding:"3px 0"}}>{toDateStr(new Date())}</td></tr>
                        </tbody>
                      </table>
                      <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
                        <thead>
                          <tr style={{borderBottom:"2px solid #000"}}>
                            <th style={{textAlign:"left",padding:"4px 8px"}}>Date</th>
                            <th style={{textAlign:"left",padding:"4px 8px"}}>Type</th>
                            <th style={{textAlign:"left",padding:"4px 8px"}}>Notified</th>
                            <th style={{textAlign:"left",padding:"4px 8px"}}>Min Late</th>
                            <th style={{textAlign:"left",padding:"4px 8px"}}>Note</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.length===0&&<tr><td colSpan={5} style={{padding:"8px",color:"#666"}}>No incidents in this period.</td></tr>}
                          {rows.map(a=>(
                            <tr key={a.id} style={{borderBottom:"1px solid #ccc"}}>
                              <td style={{padding:"4px 8px"}}>{a.incident_date}</td>
                              <td style={{padding:"4px 8px"}}>{a.type}</td>
                              <td style={{padding:"4px 8px"}}>{a.notified?"Yes":"No"}</td>
                              <td style={{padding:"4px 8px"}}>{a.type==="Tardy"?(a.minutes_late||""):""}</td>
                              <td style={{padding:"4px 8px"}}>{a.note||""}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div style={{marginTop:40,display:"flex",gap:60}}>
                        <div style={{flex:1,borderTop:"1px solid #000",paddingTop:4,fontSize:11}}>Supervisor Signature</div>
                        <div style={{flex:1,borderTop:"1px solid #000",paddingTop:4,fontSize:11}}>Date</div>
                      </div>
                    </div>
                  </div>
                </>
              );
            })()}
          </Card>

          <Card solid style={{padding:20,marginBottom:16}}>
            <SectionHead>Attendance Summary ({reportFrom} – {reportTo})</SectionHead>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:12}}>
              {employees.map(emp=>{
                const recent=attendance.filter(a=>a.employee_id===emp.id&&a.incident_date>=reportFrom&&a.incident_date<=reportTo);
                const absences=recent.filter(a=>a.type==="Absence").length;
                const tardies=recent.filter(a=>a.type==="Tardy").length;
                const noCall=recent.filter(a=>!a.notified).length;
                return(
                  <div key={emp.id} style={{background:"rgba(8,4,4,0.88)",borderRadius:10,padding:"14px 16px",border:`1px solid ${C.border}`}}>
                    <div style={{fontWeight:800,color:C.text,fontSize:13,marginBottom:8}}>{emp.name}</div>
                    <div style={{display:"flex",justifyContent:"space-between",fontSize:12,marginBottom:4}}>
                      <span style={{color:C.muted}}>Absences</span>
                      <span style={{color:absences>0?C.red:C.muted,fontWeight:700}}>{absences}</span>
                    </div>
                    <div style={{display:"flex",justifyContent:"space-between",fontSize:12,marginBottom:noCall>0?4:0}}>
                      <span style={{color:C.muted}}>Tardies</span>
                      <span style={{color:tardies>0?C.amber:C.muted,fontWeight:700}}>{tardies}</span>
                    </div>
                    {noCall>0&&<div style={{display:"flex",justifyContent:"space-between",fontSize:12}}>
                      <span style={{color:C.muted}}>No-call</span>
                      <span style={{color:C.red,fontWeight:700}}>{noCall}</span>
                    </div>}
                  </div>
                );
              })}
            </div>
          </Card>

          <Card solid style={{padding:20,marginBottom:16}}>
            <SectionHead>Log New Incident</SectionHead>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:10,marginBottom:12}}>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>EMPLOYEE</label>
                <Select value={newIncident.employee_id} onChange={v=>setNewIncident(p=>({...p,employee_id:v}))} style={{width:"100%"}}>
                  <option value="">Select…</option>
                  {employees.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}
                </Select>
              </div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>DATE</label>
                <Input type="date" value={newIncident.incident_date} onChange={v=>setNewIncident(p=>({...p,incident_date:v}))}/>
              </div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>TYPE</label>
                <Select value={newIncident.type} onChange={v=>setNewIncident(p=>({...p,type:v,minutes_late:v==="Absence"?"":p.minutes_late}))} style={{width:"100%"}}>
                  <option value="Absence">Absence</option>
                  <option value="Tardy">Tardy</option>
                </Select>
              </div>
            </div>
            <div style={{display:"flex",gap:16,alignItems:"flex-end",marginBottom:12,flexWrap:"wrap"}}>
              {newIncident.type==="Tardy"&&(
                <div style={{width:160}}><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>MINUTES LATE</label>
                  <Input type="number" value={newIncident.minutes_late} onChange={v=>setNewIncident(p=>({...p,minutes_late:v}))} placeholder="e.g. 15"/>
                </div>
              )}
              <label style={{display:"flex",alignItems:"center",gap:8,color:C.muted,fontSize:13,cursor:"pointer",paddingBottom:9}}>
                <input type="checkbox" checked={newIncident.notified} onChange={e=>setNewIncident(p=>({...p,notified:e.target.checked}))}/>
                Called/texted before shift
              </label>
            </div>
            <div style={{marginBottom:14}}>
              <label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>NOTE (OPTIONAL)</label>
              <Textarea value={newIncident.note} onChange={v=>setNewIncident(p=>({...p,note:v}))} rows={2} placeholder="Additional details…"/>
            </div>
            <Btn variant="primary" onClick={logIncident} disabled={!newIncident.employee_id||!newIncident.incident_date}>🚫 Log Incident</Btn>
          </Card>

          <Card solid style={{padding:20}}>
            <SectionHead>Incident Log</SectionHead>
            {attendance.length===0&&<p style={{color:C.muted,fontSize:13}}>No incidents logged yet.</p>}
            {attendance.map(a=>(
              <div key={a.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 0",borderBottom:`1px solid ${C.border}`,gap:12,flexWrap:"wrap",fontSize:13}}>
                <div>
                  <span style={{color:C.text,fontWeight:700}}>{a.profiles?.name}</span>
                  <span style={{color:a.type==="Absence"?C.red:C.amber,marginLeft:10,fontWeight:700}}>{a.type}</span>
                  <span style={{color:C.muted,marginLeft:10}}>{a.incident_date}</span>
                  {a.type==="Tardy"&&a.minutes_late?<span style={{color:C.muted,marginLeft:8,fontSize:12}}>· {a.minutes_late} min late</span>:null}
                  {!a.notified&&<span style={{color:C.red,marginLeft:8,fontSize:12,fontWeight:700}}>· No call</span>}
                  {a.note&&<span style={{color:C.muted,marginLeft:8,fontSize:12}}>· {a.note}</span>}
                </div>
                <Btn variant="ghost" small onClick={()=>removeIncident(a.id)}>✕ Remove</Btn>
              </div>
            ))}
          </Card>
        </div>
      )}

      {/* SETTINGS */}
      {tab==="settings"&&(
        <div style={{maxWidth:560}}>
          <Card solid style={{padding:24}}>
            <SectionHead>Platform Settings</SectionHead>
            <div style={{display:"flex",flexDirection:"column",gap:14}}>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>COMPANY NAME</label><Input value={settingsForm.company||""} onChange={v=>setSettingsForm(p=>({...p,company:v}))}/></div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>SUPERVISOR NAME</label><Input value={settingsForm.supervisor||""} onChange={v=>setSettingsForm(p=>({...p,supervisor:v}))}/></div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>MANAGER EMAIL</label><Input value={settingsForm.manager_email||""} onChange={v=>setSettingsForm(p=>({...p,manager_email:v}))}/></div>
              <div><label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>PAYROLL EMAIL</label><Input value={settingsForm.payroll_email||""} onChange={v=>setSettingsForm(p=>({...p,payroll_email:v}))}/></div>
              <label style={{display:"flex",alignItems:"center",gap:8,color:C.muted,fontSize:13,cursor:"pointer"}}>
                <input type="checkbox" checked={settingsForm.download_on_export==="true"} onChange={e=>setSettingsForm(p=>({...p,download_on_export:e.target.checked?"true":"false"}))} style={{width:16,height:16}}/>
                Also download the Timesheets and Daily Reports workbooks to this computer on Export (they're always emailed and archived)
              </label>
              <div>
                <label style={{color:C.muted,fontSize:11,fontWeight:700,display:"block",marginBottom:5}}>DAILY REPORT FILE LOCATION</label>
                <Input value={settingsForm.daily_report_file_location||""} onChange={v=>setSettingsForm(p=>({...p,daily_report_file_location:v}))} placeholder="e.g. VDC/DailyReports"/>
                {looksLikeLocalPath(settingsForm.daily_report_file_location)?(
                  <p style={{color:C.amber,fontSize:11,marginTop:6}}>⚠ This looks like a computer file path, not a Storage folder name. Use a short path like <b>VDC/DailyReports</b> — not a Windows/OneDrive path.</p>
                ):(
                  <p style={{color:C.muted,fontSize:11,marginTop:6}}>Storage folder the company-wide weekly daily-report file is archived to on export.</p>
                )}
              </div>
            </div>
            <div style={{marginTop:20}}><Btn variant="primary" onClick={saveSettings}>Save Settings</Btn></div>
          </Card>
        </div>
      )}
    </div>
    </>
  );
}

// ── Root App ──────────────────────────────────────────────────────────────────
export default function App() {
  const [user,setUser]=useState(null);
  const [profile,setProfile]=useState(null);
  const [employees,setEmployees]=useState([]);
  const [projects,setProjects]=useState([]);
  const [settings,setSettings]=useState({});
  const [loading,setLoading]=useState(true);
  const [view,setView]=useState("timesheet");
  const [appError,setAppError]=useState(null);

  useEffect(()=>{
    supabase.auth.getSession().then(({data:{session}})=>{ if(session?.user) handleLogin(session.user); else setLoading(false); });
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_,session)=>{ if(session?.user) handleLogin(session.user); else { setUser(null); setProfile(null); setLoading(false); } });
    return ()=>subscription.unsubscribe();
  },[]);

  const handleLogin=async(u)=>{
    setUser(u);
    try {
      // Load or create profile — claim a pre-created invite row by email if one exists,
      // instead of creating a blank duplicate under the real auth id.
      let {data:prof}=await supabase.from("profiles").select("*").eq("id",u.id).single();
      if(!prof){
        const {data:existing}=await supabase.from("profiles").select("*").eq("email",u.email).maybeSingle();
        if(existing){
          const {data:updated}=await supabase.from("profiles").update({id:u.id}).eq("id",existing.id).select().single();
          prof=updated||{...existing,id:u.id};
        } else {
          const name=u.user_metadata?.name||u.email?.split("@")[0]||"User";
          const {data:newProf}=await supabase.from("profiles").insert({id:u.id,name,email:u.email,role:"employee",is_manager:false}).select().single();
          prof=newProf||{id:u.id,name:u.user_metadata?.name||"User",email:u.email,is_manager:false,role:"employee"};
        }
      }
      setProfile(prof);
      // Load all data with error handling
      const [{data:emps},{data:projs},{data:setts}]=await Promise.all([
        supabase.from("profiles").select("*").order("name"),
        supabase.from("projects").select("*,employee_projects(employee_id)").order("project_num"),
        supabase.from("app_settings").select("*"),
      ]);
      setEmployees(emps||[]);
      setProjects((projs||[]).map(p=>({...p,assigned:p.employee_projects?.some(ep=>ep.employee_id===u.id)})));
      const settObj={locations:DEFAULT_LOCATIONS};
      (setts||[]).forEach(s=>{settObj[s.key]=s.value;});
      setSettings(settObj);
    } catch(err) {
      console.error("Login data load error:",err);
      setAppError(err?.message||"Unknown error loading app data. Please refresh and try again.");
    }
    setLoading(false);
  };

  const handleSignOut=async()=>{
    await supabase.auth.signOut();
    setUser(null); setProfile(null);
  };

  if(loading) return(
    <div style={{minHeight:"100vh",background:C.bg,display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'DM Sans',system-ui,sans-serif"}}>
      <BeardCanvas/>
      <div style={{position:"relative",zIndex:1,textAlign:"center",color:C.muted}}>
        <div style={{width:48,height:48,borderRadius:12,background:"linear-gradient(135deg,#8b0000,#c0392b)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 16px"}}>
          <span style={{fontWeight:900,fontSize:20,color:C.white}}>B</span>
        </div>
        Loading…
      </div>
    </div>
  );

  if(appError){
    const isPause=isConnectionError(appError);
    return(
      <div style={{minHeight:"100vh",background:C.bg,display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'DM Sans',system-ui,sans-serif",padding:24}}>
        <BeardCanvas/>
        <div style={{position:"relative",zIndex:1,textAlign:"center",maxWidth:520}}>
          <div style={{marginBottom:16,fontSize:48}}>{isPause?"😴":"⚠️"}</div>
          <div style={{background:isPause?"rgba(20,14,0,0.92)":C.redDim,border:`1px solid ${isPause?C.amber:C.red}`,borderRadius:14,padding:28,marginBottom:20}}>
            {isPause?(
              <>
                <div style={{color:C.amber,fontWeight:900,fontSize:18,marginBottom:10}}>Database Sleeping</div>
                <div style={{color:C.text,fontSize:14,lineHeight:1.7,marginBottom:16}}>
                  The BIS Timesheet database has gone to sleep due to inactivity.<br/>
                  This happens automatically on the free Supabase plan after 7 days.
                </div>
                <div style={{background:"rgba(0,0,0,0.4)",borderRadius:8,padding:"12px 16px",marginBottom:16,textAlign:"left"}}>
                  <div style={{color:C.amber,fontWeight:700,fontSize:12,marginBottom:8}}>TO WAKE IT UP:</div>
                  <div style={{color:C.muted,fontSize:12,lineHeight:1.8}}>
                    1. Go to <span style={{color:C.accent}}>supabase.com</span> and sign in<br/>
                    2. Open project <span style={{color:C.gold}}>beard-timesheet</span><br/>
                    3. Click <span style={{color:C.green,fontWeight:700}}>"Restore project"</span> when prompted<br/>
                    4. Wait ~60 seconds then refresh this page
                  </div>
                </div>
                <div style={{color:C.muted,fontSize:11}}>
                  💡 Tip: Upgrade to Supabase Pro ($25/mo) to prevent this from happening.
                </div>
              </>
            ):(
              <>
                <div style={{color:C.red,fontWeight:800,fontSize:16,marginBottom:10}}>⚠ Connection Error</div>
                <div style={{color:C.text,fontSize:13,lineHeight:1.6,marginBottom:12}}>{appError}</div>
                <div style={{color:C.muted,fontSize:11}}>Try refreshing the page. If the problem persists, contact your administrator.</div>
              </>
            )}
          </div>
          <div style={{display:"flex",gap:10,justifyContent:"center"}}>
            <Btn variant="primary" onClick={()=>window.location.reload()}>↻ Refresh Page</Btn>
            <Btn variant="ghost" onClick={()=>{setAppError(null);setLoading(false);setUser(null);setProfile(null);}}>← Back to Login</Btn>
          </div>
        </div>
      </div>
    );
  }

  if(!user||!profile) return <LoginScreen onLogin={handleLogin}/>;

  const isManager=profile.is_manager;
  const myProjects=projects.filter(p=>p.assigned||p.employee_projects?.some(ep=>ep.employee_id===profile.id));

  const navTabs=[
    {id:"timesheet",label:"⏱ My Timesheet"},
    ...(isManager?[{id:"manager",label:"📋 Manager Review"},{id:"admin",label:"🔧 Admin"}]:[]),
  ];

  return(
    <div style={{minHeight:"100vh",background:C.bg,fontFamily:"'DM Sans',system-ui,sans-serif",color:C.text,position:"relative"}}>
      <BeardCanvas/>
      {/* Header */}
      <div style={{background:"rgba(12,6,6,0.92)",borderBottom:`1px solid ${C.border}`,padding:"0 24px",position:"sticky",top:0,zIndex:50,backdropFilter:"blur(10px)"}}>
        <div style={{maxWidth:1100,margin:"0 auto",display:"flex",alignItems:"center",justifyContent:"space-between",height:64,position:"relative"}}>
          <div style={{display:"flex",alignItems:"center",gap:14}}>
            <div style={{width:40,height:40,borderRadius:10,background:"linear-gradient(135deg,#8b0000,#c0392b)",display:"flex",alignItems:"center",justifyContent:"center",border:"2px solid #c0392b44",boxShadow:"0 0 16px rgba(192,57,43,0.3)"}}>
              <span style={{fontWeight:900,fontSize:16,color:C.white}}>B</span>
            </div>
            <div>
              <div style={{display:"flex",alignItems:"baseline",gap:6}}>
                <span style={{fontWeight:900,fontSize:17,color:C.white,letterSpacing:2,textTransform:"uppercase"}}>BEARD</span>
                <span style={{fontWeight:900,fontSize:17,color:C.accent,letterSpacing:2,textTransform:"uppercase"}}>&ldquo;ONE&rdquo;</span>
              </div>
              <div style={{color:C.muted,fontSize:10,letterSpacing:2,textTransform:"uppercase",marginTop:-1}}>1% better every day</div>
            </div>
          </div>
          <div style={{position:"absolute",left:"50%",transform:"translateX(-50%)",textAlign:"center"}}>
            <div style={{fontWeight:900,fontSize:13,color:C.text,letterSpacing:3,textTransform:"uppercase"}}>VDC Department</div>
            <div style={{color:C.accent,fontSize:9,letterSpacing:3,textTransform:"uppercase",marginTop:1}}>Timesheet Platform</div>
          </div>
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            <div style={{textAlign:"right"}}>
              <div style={{color:C.text,fontSize:13,fontWeight:700}}>{profile.name}</div>
              <div style={{color:C.muted,fontSize:11}}>{isManager?"Manager":"Employee"}</div>
            </div>
            <Btn variant="ghost" small onClick={handleSignOut}>Sign Out</Btn>
          </div>
        </div>
      </div>

      {/* Nav */}
      <div style={{background:"rgba(12,6,6,0.88)",borderBottom:`1px solid ${C.border}`,padding:"0 24px",position:"sticky",top:64,zIndex:49,backdropFilter:"blur(10px)"}}>
        <div style={{maxWidth:1100,margin:"0 auto",display:"flex",gap:0,overflowX:"auto"}}>
          {navTabs.map(tab=>(
            <button key={tab.id} onClick={()=>setView(tab.id)}
              style={{background:"none",border:"none",borderBottom:`3px solid ${view===tab.id?C.accent:"transparent"}`,color:view===tab.id?C.accent:C.muted,cursor:"pointer",fontFamily:"inherit",fontWeight:700,fontSize:13,padding:"14px 18px",whiteSpace:"nowrap",letterSpacing:.3,transition:"color .15s"}}>
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div style={{padding:"32px 24px",maxWidth:780,margin:"0 auto"}}>
        {view==="timesheet"&&<EmployeeView profile={profile} projects={myProjects} settings={settings}/>}
        {view==="manager"&&isManager&&<ManagerView employees={employees} projects={projects} settings={settings}/>}
        {view==="admin"&&isManager&&<AdminConsole employees={employees} setEmployees={setEmployees} projects={projects} setProjects={setProjects} settings={settings} setSettings={setSettings} currentUser={profile}/>}
      </div>
    </div>
  );
}
