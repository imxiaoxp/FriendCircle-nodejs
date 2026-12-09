'use strict';

const { csrfInput } = require('../../auth');
const { mailConfigured } = require('../../mail');
const { opt, siteLogo } = require('../../site');
const { storageFromEnv } = require('../../storage/index');
const { esc } = require('../../utils');
const { adminShell, mailCodeScript } = require('./shell');

function loginPage(error, mode, ok) {
  const canReg = opt('registerEnabled', '0') === '1';
  const mailOn = mailConfigured();
  const reg = canReg && mode === 'register';
  const bg = String(opt('loginBg', '') || '').trim();
  const bgUrl = bg ? encodeURI(bg).replace(/'/g, '%27').replace(/"/g, '%22') : '';
  const codeRow = '<div style="display:flex;gap:8px;margin-top:6px">'
    + '<input type="text" name="code" inputmode="numeric" placeholder="6 位邮箱验证码" style="margin-top:0;flex:1" required>'
    + '<button type="button" class="btn gray" data-send-code="register" style="white-space:nowrap;padding:9px 14px">获取验证码</button></div>'
    + (opt('captchaEnabled', '0') === '1'
      ? '<div style="display:flex;gap:8px;align-items:center;margin-top:8px">'
        + '<span data-captcha-img style="display:inline-flex;border-radius:8px;overflow:hidden;line-height:0;min-height:40px;min-width:120px"></span>'
        + '<button type="button" class="btn gray" data-captcha-refresh style="padding:6px 10px;font-size:12px">换一张</button></div>'
        + '<input type="text" name="captcha" placeholder="请输入图中 4 位字符" autocomplete="off" maxlength="8" style="margin-top:8px">'
      : '')
    + '<span class="muted" data-code-msg></span>';
  return adminShell('登录', '<div class="card login">'
    + '<div class="login-brand"><img class="login-logo" src="' + esc(siteLogo()) + '" alt="Logo">'
    + '<h2>' + esc(opt('title', '朋友圈')) + '</h2></div>'
    + (error ? '<div class="msg err">' + esc(error) + '</div>' : '')
    + (ok ? '<div class="msg ok">' + esc(ok) + '</div>' : '')
    + (canReg
      ? '<div class="login-tabs"><button type="button" data-tab="login" class="' + (reg ? '' : 'active') + '">登录</button>'
        + '<button type="button" data-tab="register" class="' + (reg ? 'active' : '') + '">注册</button></div>'
      : '')
    + '<form method="post" action="/admin/login" id="fcLoginForm"' + (reg ? ' hidden' : '') + '>'
    + csrfInput()
    + '<label>账号<input type="text" name="username" placeholder="账号或邮箱" autocomplete="username" autofocus required></label>'
    + '<label>密码<input type="password" name="password" autocomplete="current-password" required></label>'
    + '<button class="btn block" type="submit">登录</button>'
    + (mailOn ? '<p class="muted" style="text-align:center;margin:10px 0 0"><a href="/admin/forgot">忘记密码？</a></p>' : '')
    + '</form>'
    + (canReg
      ? '<form method="post" action="/admin/register" id="fcRegisterForm"' + (reg ? '' : ' hidden') + '>'
        + csrfInput()
        + '<label>账号<input type="text" name="username" placeholder="2-20 位字母、数字、下划线或中文" autocomplete="username" required></label>'
        + '<label>昵称<input type="text" name="nickname" placeholder="显示在动态卡片上，留空则同账号"></label>'
        + '<label>邮箱<input type="email" name="mail" placeholder="' + (mailOn ? '用于接收验证码与评论提醒' : '选填，用于 Gravatar 头像') + '"' + (mailOn ? ' required' : '') + '></label>'
        + (mailOn ? '<label>邮箱验证码' + codeRow + '</label>' : '')
        + '<label>密码<input type="password" name="password" placeholder="至少 8 位" autocomplete="new-password" required></label>'
        + '<label>确认密码<input type="password" name="password2" autocomplete="new-password" required></label>'
        + '<button class="btn block" type="submit">注册并登录</button>'
        + '</form>'
      : '')
    + '</div>'
    + (canReg
      ? '<script>(function(){var tabs=document.querySelectorAll(".login-tabs button"),lf=document.getElementById("fcLoginForm"),rf=document.getElementById("fcRegisterForm");if(!tabs.length)return;'
        + 'function show(k){tabs.forEach(function(b){b.classList.toggle("active",b.getAttribute("data-tab")===k);});lf.hidden=k!=="login";rf.hidden=k!=="register";var f=k==="login"?lf:rf;var i=f.querySelector("input[name=username]");if(i)i.focus();}'
        + 'tabs.forEach(function(b){b.addEventListener("click",function(){show(b.getAttribute("data-tab"));});});})();</script>'
        + (mailOn ? mailCodeScript('fcRegisterForm', 'register') : '')
      : ''), false, 'login-page' + (bgUrl ? ' has-bg' : ''), bgUrl ? "--fc-login-bg:url('" + bgUrl + "')" : '');
}

/* 找回密码：邮箱验证码重置密码 */
function forgotPage(error) {
  const mailOn = mailConfigured();
  const bg = String(opt('loginBg', '') || '').trim();
  const bgUrl = bg ? encodeURI(bg).replace(/'/g, '%27').replace(/"/g, '%22') : '';
  return adminShell('找回密码', '<div class="card login">'
    + '<div class="login-brand"><img class="login-logo" src="' + esc(siteLogo()) + '" alt="Logo">'
    + '<h2>找回密码</h2></div>'
    + (error ? '<div class="msg err">' + esc(error) + '</div>' : '')
    + (mailOn
      ? '<p class="muted" style="margin:0 0 14px">输入注册邮箱，获取验证码后即可设置新密码。</p>'
        + '<form method="post" action="/admin/reset" id="fcResetForm">'
        + csrfInput()
        + '<label>注册邮箱<input type="email" name="mail" placeholder="账号绑定的邮箱" autofocus required></label>'
        + '<label>邮箱验证码<div style="display:flex;gap:8px;margin-top:6px">'
        + '<input type="text" name="code" inputmode="numeric" placeholder="6 位邮箱验证码" style="margin-top:0;flex:1" required>'
        + '<button type="button" class="btn gray" data-send-code="reset" style="white-space:nowrap;padding:9px 14px">获取验证码</button></div>'
        + (opt('captchaEnabled', '0') === '1'
          ? '<div style="display:flex;gap:8px;align-items:center;margin-top:8px">'
            + '<span data-captcha-img style="display:inline-flex;border-radius:8px;overflow:hidden;line-height:0;min-height:40px;min-width:120px"></span>'
            + '<button type="button" class="btn gray" data-captcha-refresh style="padding:6px 10px;font-size:12px">换一张</button></div>'
            + '<input type="text" name="captcha" placeholder="请输入图中 4 位字符" autocomplete="off" maxlength="8" style="margin-top:8px">'
          : '')
        + '<span class="muted" data-code-msg></span></label>'
        + '<label>新密码<input type="password" name="password" placeholder="至少 8 位" autocomplete="new-password" required></label>'
        + '<label>确认新密码<input type="password" name="password2" autocomplete="new-password" required></label>'
        + '<button class="btn block" type="submit">重置密码</button></form>'
        + mailCodeScript('fcResetForm', 'reset')
      : '<div class="msg err">站点尚未开启邮件功能，暂时无法通过邮箱找回密码，请联系管理员。</div>')
    + '<p class="muted" style="text-align:center;margin:14px 0 0"><a href="/admin/login">返回登录</a></p>'
    + '</div>', false, 'login-page' + (bgUrl ? ' has-bg' : ''), bgUrl ? "--fc-login-bg:url('" + bgUrl + "')" : '');
}

function installPage(error) {
  const envCfg = storageFromEnv();
  const envNames = { mysql: 'MySQL', postgres: 'PostgreSQL', supabase: 'Supabase' };
  const envLabel = envCfg ? (envNames[envCfg.type] || envCfg.type) : '';
  return adminShell('安装', '<div class="card login"><h2>初始化安装</h2>'
    + (error ? '<div class="msg err">' + esc(error) + '</div>' : '')
    + '<p class="muted" style="margin:0 0 14px">安装时创建的第一个账号为管理员，可管理全部动态与评论；其他账号只能管理自己的内容。</p>'
    + '<form method="post" action="/install" id="fcInstallForm">'
    + csrfInput()
    + '<label>站点名称<input type="text" name="title" placeholder="例如：大叔的日常" required autofocus></label>'
    + '<label>管理员账号<input type="text" name="username" placeholder="2-20 位字母、数字、下划线或中文" required></label>'
    + '<label>博主昵称<input type="text" name="nickname" placeholder="显示在动态卡片上的名字" required></label>'
    + '<label>博主邮箱<input type="email" name="mail" placeholder="用于默认显示 Gravatar 头像" required></label>'
    + '<label>站点签名<input type="text" name="signature" placeholder="选填，一句话介绍"></label>'
    + '<label>管理密码<input type="password" name="password" placeholder="至少 8 位" required></label>'
    + '<label>确认密码<input type="password" name="password2" required></label>'
    + '<h3 style="margin:20px 0 8px">存储配置</h3>'
    + '<p class="muted" style="margin:0 0 10px">使用关系型分表存储：本地 SQLite（data/data.db）、MySQL、PostgreSQL 或 Supabase。安装时会先测试连接。</p>'
    + (envCfg ? '<p class="muted" style="margin:0 0 10px">已检测到环境变量中的存储配置（' + esc(envLabel) + '），默认使用它；重新部署后会自动从远端恢复数据。</p>' : '')
    + '<label>存储类型<select name="storageType" id="fcStorageType">'
    + (envCfg ? '<option value="env" selected>使用环境变量中的存储（' + esc(envLabel) + '）</option>' : '')
    + '<option value="sqlite">本地 SQLite 数据库' + (envCfg ? '' : '（默认）') + '</option>'
    + '<option value="mysql">MySQL / MariaDB</option>'
    + '<option value="postgres">PostgreSQL</option>'
    + '<option value="supabase">Supabase (REST)</option>'
    + '</select></label>'
    + '<div data-storage="mysql postgres">'
    + '<div class="row"><label>主机<input type="text" name="stHost" placeholder="127.0.0.1"></label>'
    + '<label>端口<input type="text" name="stPort" placeholder="MySQL 3306 / PostgreSQL 5432"></label></div>'
    + '<div class="row"><label>用户名<input type="text" name="stUser"></label>'
    + '<label>密码<input type="password" name="stPassword"></label></div>'
    + '<label>数据库名<input type="text" name="stDatabase"></label>'
    + '<label style="display:flex;align-items:center;gap:6px;margin-top:2px">'
    + '<input type="checkbox" name="stSsl" value="1" style="width:auto;margin:0">'
    + '<span>启用 TLS（数据库强制加密连接时勾选）</span></label>'
    + '<p class="muted" style="margin:0">首次连接会自动创建 fc_* 数据表。</p>'
    + '</div>'
    + '<div data-storage="supabase">'
    + '<label>项目 URL<input type="text" name="stUrl" placeholder="https://xxxx.supabase.co"></label>'
    + '<label>service_role Key<input type="password" name="stToken" placeholder="eyJhbGciOiJIUzI1NiIs..."></label>'
    + '<p class="muted" style="margin:12px 0 6px">首次使用请先在 Supabase → SQL Editor 执行项目根目录的 supabase-schema.sql 建表。</p>'
    + '</div>'
    + '<button class="btn" type="submit">开始安装</button>'
    + '</form></div>'
    + '<script>(function(){var s=document.getElementById("fcStorageType");function sync(){var v=s.value;var els=document.querySelectorAll("[data-storage]");for(var i=0;i<els.length;i++){var on=els[i].getAttribute("data-storage").split(" ").indexOf(v)!==-1;els[i].style.display=on?"":"none";var f=els[i].querySelectorAll("input,select,textarea");for(var j=0;j<f.length;j++){f[j].disabled=!on;}}}s.addEventListener("change",sync);sync();})();</script>');
}

module.exports = {
  loginPage,
  forgotPage,
  installPage
};
