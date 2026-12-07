export function patchLoginPage(bundle) {
  const replaceOnce = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`Login page patch target changed: ${before.slice(0, 100)}`);
    bundle = bundle.replace(before, after);
  };
  const start = bundle.indexOf('function KO(){');
  const end = bundle.indexOf('function F2(', start);
  if (start < 0 || end < 0) throw new Error('Login introduction component was not found');
  const introduction = 'function KO(){return e.jsxs("div",{className:"auth-introduction",children:[e.jsxs("h1",{children:["让每一次收获，",e.jsx("br",{}),"都有迹可循。"]}),e.jsx("p",{children:"从一杆渔获到一段航程，在这里整理你的收获记录。"}),e.jsxs("ul",{"aria-label":"记录与管理",children:[e.jsx("li",{children:"渔获记录"}),e.jsx("li",{children:"航线设置"}),e.jsx("li",{children:"收藏管理"})]})]})}';
  bundle = bundle.slice(0, start) + introduction + bundle.slice(end);
  replaceOnce(
    'function F2({sessionExpired:t=!1,serverError:n=!1,accountError:i}){',
    'function F2({sessionExpired:t=!1,serverError:n=!1,accountError:i}){x.useEffect(()=>{const title=document.title,icon=document.querySelector("link[rel=icon]"),href=icon?.getAttribute("href");document.title="渔获管理系统";icon?.setAttribute("href","data:,");return()=>{document.title=title;if(icon&&href!==null&&href!==void 0)icon.setAttribute("href",href)}},[]);',
  );
  replaceOnce('className:"auth-frame",children:', 'className:"auth-frame catch-login",children:');
  replaceOnce(
    'className:"auth-brand",children:[e.jsx(qO,{}),e.jsxs("span",',
    'className:"auth-brand",children:[e.jsxs("span",',
  );
  replaceOnce(
    'e.jsx("strong",{children:"奥术摸鱼大师"}),e.jsx("small",{children:"Arcane Reelax"})',
    'e.jsx("strong",{children:"渔获管理系统"})',
  );
  replaceOnce(
    'className:"auth-heading",children:[e.jsx(Rn,{"aria-hidden":"true"}),e.jsxs("div",',
    'className:"auth-heading",children:[e.jsxs("div",',
  );
  replaceOnce('"回到钓具台"', '"登录账户"');
  replaceOnce('"领取新手钓竿"', '"创建账户"');
  replaceOnce('"登录后继续当前运行"', '"查看渔获、航线与收藏记录。"');
  replaceOnce('"创建角色并解锁 [B1]月落溪谷"', '"创建账户，开始记录你的收获。"');
  replaceOnce('children:"[B1]月落溪谷 · 潮汐记录台"', 'children:"渔获记录，随航程延续。"');
  return bundle;
}
