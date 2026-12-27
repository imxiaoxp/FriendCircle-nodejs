!function () {
  "use strict";
  var e = document.getElementById("fc-theme-toggle");
  e && e.addEventListener("click", function () {
    var e = document.documentElement, t = "dark" !== e.getAttribute("data-theme"); t ? e.setAttribute("data-theme", "dark") : e.removeAttribute("data-theme"); try {
      localStorage.setItem("fc-theme-mode", t ? "dark" : "light")
    } catch (e) {
    }
  }
  );
  var t = document.getElementById("fc-forget");
  function n() {
    if (t) {
      var e = !1;
      try {
        e = !!h().author
      } catch (e) {
      }
      t.hidden = !e || !!document.querySelector(".fc-profile-row[data-login-mail]")
    }
  }
  t && (t.addEventListener("click", function () {
    try {
      localStorage.removeItem("fc-commenter")
    } catch (e) {
    }
    y(); try {
      var e = t.getAttribute("data-forget-url"); e && fetch(e, {
        method: "POST", credentials: "same-origin"
      }
      ).then(be).catch (y)
    } catch (e) {
    }
    document.querySelectorAll(".fc-inline-form").forEach(function (e) {
      ["author", "mail", "url"].forEach(function (t) {
        var n = e.querySelector('[name="' + t + '"]'); n && (n.value = "")
      }
      ), e.removeAttribute("data-has-info"); var t = e.querySelector(".fc-inline-avatar"); t && t.remove()
    }
    ), be(), m(null, "已清除你的个人信息"), t.hidden = !0
  }
  ), n());
  var a = document.getElementById("fc-topbar"), i = document.getElementById("fc-backtop");
  if (a || i) {
    var r = function () {
      var e = document.querySelector(".fc-header");
      a && a.classList.toggle("solid", !!e && window.scrollY > e.offsetHeight - 52), i && (i.hidden = window.scrollY <= 300)
    };
    window.addEventListener("scroll", r, {
      passive: !0
    }
    ), r()
  }
  function o() {
    document.querySelectorAll(".fc-card").forEach(function (e) {
      var t = e.querySelector(".fc-text.fc-fold"), n = e.querySelector(".fc-fulltext"); t && n && (n.hidden = t.scrollHeight <= t.clientHeight + 2)
    }
    )
  }
  !function () {
    function e(e) {
      e(document), document.querySelectorAll("iframe").forEach(function (t) {
        try {
          t.contentDocument && e(t.contentDocument)
        } catch (e) {
        }
      }
      )
    }
    function t(e) {
      return "VIDEO" === e.tagName && !(!e.closest || !e.closest(".fc-cover"))
    }
    function n(e) {
      return "number" == typeof e.fcStartedAt ? e.fcStartedAt: 0
    }
    function a(e) {
      var t = e[e.length - 1];
      return e.forEach(function (e) {
        n(e) > n(t) && (t = e)
      }
      ), t
    }
    function i() {
      var i = function () {
        var n = [];
        return e(function (e) {
          e.querySelectorAll("audio, video").forEach(function (e) {
            t(e) || e.paused || n.push(e)
          }
          )
        }
        ), (window.aplayers || []).forEach(function (e) {
          e && e.audio && !e.audio.paused && n.push(e.audio)
        }
        ), n
      }();
      if (!(i.length < 2)) {
        var r = [], o = [];
        i.forEach(function (e) {
          ("VIDEO" === e.tagName ? r: o).push(e)
        }
        );
        var c = r.length ? a(r) : null, l = o.length ? a(o) : null;
        if (r.forEach(function (e) {
          if (e !== c)try {
            e.pause()
          } catch (e) {
          }
        }
        ), o.forEach(function (e) {
          if (e !== l)try {
            e.pause()
          } catch (e) {
          }
        }
        ), c && l && !c.muted)if (n(c) > n(l))try {
          l.pause()
        } catch (e) {
        } else try {
          c.pause()
        } catch (e) {
        }
      }
    }
    function r(e) {
      e && (e.fcStartedAt = Date.now()), i()
    }
    function o(e) {
      e.addEventListener("play", function (e) {
        var n = e.target; n && n.pause && !t(n) && r(n)
      }, !0)
    }
    function c(e) {
      if (e && !e.fcMutexBound) {
        if (e.fcMutexBound = !0, function (e) {
          try {
            var t = e.container.querySelector(".aplayer-body"); if (!t || t.fcMinified)return; t.fcMinified = !0; var n = t.querySelector(".aplayer-pic"); [".aplayer-play", ".aplayer-pause"].forEach(function (a) {
              var i = n && n.querySelector(a); i && (t.appendChild(i), i.addEventListener("click", function (t) {
                t.stopPropagation(); try {
                  e.toggle()
                } catch (e) {
                }
              }
              ))
            }
            ); var a = function () {
              var e = (n && n.style.backgroundImage || "").match(/url\(["']?([^"')]+)["']?\)/); t.style.setProperty("--fc-apidata", e ? 'url("' + e[1] + '")' : "none")
            }; if (a(), n && window.MutationObserver && new MutationObserver(a).observe(n, {
              attributes: !0, attributeFilter: ["style"]
            }
            ), e.container.classList.contains("aplayer-withlist")) {
              var i = e.container.querySelector(".aplayer-list"); if (i && !e.container.querySelector(".fc-aplist-toggle")) {
                var r = document.createElement("button"); r.type = "button", r.className = "fc-aplist-toggle", r.setAttribute("aria-label", "收起/展开播放列表"), r.innerHTML = '<span class="fc-aplist-text-open">展开列表</span><span class="fc-aplist-text-close">关闭列表</span>', r.addEventListener("click", function (e) {
                  e.stopPropagation(); try {
                    var t = i.querySelector("ol"), n = i.offsetHeight > 1; i.style.height = n ? "0px" : t ? t.scrollHeight + "px" : "auto", r.classList.toggle("fc-aplist-opened", !n)
                  } catch (e) {
                  }
                }
                ), i.offsetHeight > 1 && (i.style.height = "0px"), i.insertAdjacentElement("afterend", r)
              }
            }
            var o = e.options && e.options.audio; Array.isArray(o) && o.length > 1 && (e.container.classList.add("fc-apmulti"), [["fc-apnext", "下一首", e.skipForward, '<path d="M14.4 5H17v14h-2.6zM4 5v14l9.2-7z"/>']].forEach(function (n) {
              if (!t.querySelector("." + n[0])) {
                var a = document.createElement("button"); a.type = "button", a.className = n[0], a.setAttribute("aria-label", n[1]), a.title = n[1], a.innerHTML = '<svg viewBox="0 0 24 24">' + n[3] + "</svg>", a.addEventListener("click", function (t) {
                  t.stopPropagation(); try {
                    n[2].call(e)
                  } catch (e) {
                  }
                }
                ), t.appendChild(a)
              }
            }
            ))
          } catch (e) {
          }
        }(e), e.list && "function" == typeof e.list.switch && !e.list.fcSafeSwitch) {
          var t = e.list.switch .bind(e.list);
          e.list.fcSafeSwitch = !0, e.list.switch = function (e) {
            try {
              return t(e)
            } catch (e) {
            }
          }
        }
        e.audio && "function" == typeof e.audio.addEventListener && e.audio.addEventListener("play", function () {
          r(e.audio)
        }
        ), "function" == typeof e.on && e.on("play", function () {
          r(e.audio)
        }
        )
      }
    }
    function l() {
      var e = window.APlayer;
      if ("function" == typeof e && !e.fcMutexWrapped) {
        var t = function (t) {
          var n = new e(t);
          return c(n), n
        };
        for (var n in t.prototype = e.prototype, e)Object.prototype.hasOwnProperty.call(e, n) && (t[n] = e[n]);
        t.fcMutexWrapped = !0, window.APlayer = t
      }
    }
    function s() {
      l(), (window.aplayers || []).forEach(c)
    }
    window.fcMarkMediaStarted = r, o(document), document.addEventListener("load", function (e) {
      var t = e.target; if (t && "IFRAME" === t.tagName)try {
        var n = t.contentDocument; n && !n.fcMutexBound && (n.fcMutexBound = !0, o(n))
      } catch (e) {
      }
    }, !0), e(function (e) {
      e === document || e.fcMutexBound || (e.fcMutexBound = !0, o(e))
    }
    ), l(), "loading" === document.readyState ? document.addEventListener("DOMContentLoaded", function () {
      setTimeout(s, 0)
    }
    ) : setTimeout(s, 0), setInterval(i, 600)
  }(), i && i.addEventListener("click", function () {
    window.scrollTo({
      top: 0, behavior: "smooth"
    }
    )
  }
  ), function () {
    var e = document.getElementById("fc-music"), t = document.getElementById("fc-bgm");
    if (e && t) {
      var n = document.getElementById("fc-music-info"), a = document.getElementById("fc-music-name"), i = document.getElementById("fc-music-next"), r = [];
      try {
        r = JSON.parse(e.getAttribute("data-songs") || "[]") || []
      } catch (e) {
      }
      if (r.length) {
        var o = - 1;
        t.addEventListener("play", function () {
          e.classList.add("playing")
        }
        ), t.addEventListener("pause", function () {
          e.classList.remove("playing")
        }
        ), t.addEventListener("ended", function () {
          s(l())
        }
        );
        var c = document.getElementById("fc-music-toggle");
        c && c.addEventListener("click", function () {
          t.paused ? s(o >= 0 ? o: l()) : t.pause()
        }
        ), i && i.addEventListener("click", function () {
          s(l())
        }
        )
      }
    }
    function l() {
      if (1 === r.length)return 0;
      var e;
      do {
        e = Math.floor(Math.random() * r.length)
      } while (e === o);
      return e
    }
    function s(e) {
      var i = r[e];
      if (i) {
        o = e, t.getAttribute("src") !== i.url && (t.src = i.url), function (e) {
          if (n && (n.hidden = !1), a) {
            a.textContent = "";
            var t = document.createElement("span");
            t.className = "fc-music-name-text", t.textContent = e.name || "未知曲目", a.appendChild(t), a.classList.toggle("fc-overflow", t.scrollWidth > a.clientWidth)
          }
        }(i);
        var c = t.play();
        c && c.catch && c.catch (function () {
        }
        )
      }
    }
  }(), function () {
    var e = document.getElementById("fc-topbar");
    if (e) {
      var t = function () {
        var t = document.querySelector(".fc-detail-bar"), n = document.querySelector(".fc-back-float");
        t && n && n.classList.toggle("visible", e.classList.contains("solid") && t.getBoundingClientRect().top <= 0)
      };
      window.addEventListener("scroll", t, {
        passive: !0
      }
      ), t()
    }
  }();
  var c = !1;
  function l() {
    var e = document.cookie.match(/(?:^|;\s*)fc-liked=([^;]*)/);
    return new Set(e ? decodeURIComponent(e[1]).split(",").filter(Boolean) : [])
  }
  function s(e) {
    document.cookie = "fc-liked=" + encodeURIComponent(Array.from (e).join(",")) + "; path=/; max-age=31536000; SameSite=Lax"
  }
  function d(e) {
    var t = e.querySelector(".pill-text");
    t && (t.textContent = e.classList.contains("liked") ? "取消" : "赞")
  }
  function u() {
    var e = l();
    try {
      var t = localStorage.getItem("fc-liked");
      t && !e.has(t) && (e.add(t), s(e)), localStorage.removeItem("fc-liked")
    } catch (e) {
    }
    e.size && document.querySelectorAll(".like-btn[data-cid]").forEach(function (t) {
      e.has(t.getAttribute("data-cid")) && (t.classList.add("liked"), d(t))
    }
    )
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest(".like-btn"); if (t && !c) {
      var n = t.getAttribute("data-cid"), a = t.getAttribute("data-url"); if (n && a) {
        var i = l().has(n); c = !0; var r = new URLSearchParams; r.set("cid", n), r.set("cancel", i ? "1" : "0"), fetch(a, {
          method: "POST", body: r, credentials: "same-origin"
        }
        ).then(function (e) {
          return e.json()
        }
        ).then(function (e) {
          if ("number" == typeof e.count) {
            var a = "boolean" == typeof e.liked ? e.liked: !i, r = l(); a ? r.add(n) : r.delete (n), s(r), m(null, a ? "点赞成功" : "已取消点赞"); var o = t.closest(".fc-card"); if (o) {
              t.classList.toggle("liked", a), d(t); var c = o.querySelector(".fc-likes"), u = o.querySelector(".like-count"); c && u && (u.textContent = e.count, c.hidden = e.count <= 0, g(o), b(o))
            }
          }
        }
        ).catch (function () {
        }
        ).finally (function () {
          c = !1
        }
        )
      }
    }
  }
  ), u();
  var f = null;
  function m(e, t, n) {
    f && f._hideTimer && (clearTimeout(f._hideTimer), f._hideTimer = null), t && (f || ((f = document.createElement("div")).className = "fc-toast", document.body.appendChild(f)), f.classList.toggle("fc-toast-error", !!n), f.textContent = t, f.hidden = !1, f.offsetWidth, f.classList.add("show"), f._hideTimer = setTimeout(function () {
      f.classList.remove("show"), f._hideTimer = setTimeout(function () {
        f.hidden = !0, f._hideTimer = null
      }, 300)
    }, n ? 3e3 : 2500))
  }
  var v = 2592e6;
  function h() {
    var e = {
    };
    try {
      e = JSON.parse(localStorage.getItem("fc-commenter") || "{}") || {
      }
    } catch (e) {
    }
    if (e.author && (!e.ts || Date.now() - e.ts > v)) {
      try {
        localStorage.removeItem("fc-commenter")
      } catch (e) {
      }
      e = {
      }
    }
    return e.author || p().forEach(function (t) {
      e[t.field] || (e[t.field] = t.value)
    }
    ), e
  }
  function p() {
    var e = [];
    try {
      document.cookie.split(";").forEach(function (t) {
        var n = t.indexOf("="); if (!(n < 0)) {
          var a = t.slice(0, n).trim(); a && ["author", "mail", "url"].forEach(function (i) {
            var r = "__typecho_remember_" + i; if (a === r || a.slice(- r.length) === r) {
              var o = t.slice(n + 1); try {
                o = decodeURIComponent(o)
              } catch (e) {
              }
              e.push({
                name: a, field: i, value: o
              }
              )
            }
          }
          )
        }
      }
      )
    } catch (e) {
    }
    return e
  }
  function y() {
    try {
      var e = ["/"], t = location.pathname.split("/").filter(Boolean);
      t.pop(), t.forEach(function (n, a) {
        e.push("/" + t.slice(0, a + 1).join("/") + "/")
      }
      ), p().forEach(function (t) {
        e.forEach(function (e) {
          document.cookie = t.name + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=" + e, document.cookie = t.name + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=" + e + "; domain=" + location.hostname
        }
        )
      }
      )
    } catch (e) {
    }
  }
  function g(e) {
    var t = e && e.querySelector(".fc-panel");
    if (t) {
      var n = t.querySelector(".fc-likes:not([hidden])"), a = t.querySelector(".fc-inline-list"), i = t.querySelector(".fc-inline-form"), r = !(!a || !a.querySelector("li:not(.fc-inline-empty)")), o = !(!i || i.hidden || i.classList.contains("fc-inline-closed")), c = a && a.querySelector(".fc-inline-empty");
      c && (c.hidden = !o);
      var l = !!n || r || o;
      t.hidden = !l
    }
  }
  function w(e) {
    var t = e && e.querySelector(".fc-inline-list");
    if (t && !t.children.length) {
      var n = document.createElement("div");
      n.className = "fc-inline-empty", n.textContent = "暂无评论，来说两句吧", t.appendChild(n)
    }
  }
  function b(e) {
    var t = e && e.querySelector(".fc-panel");
    t && !t.hidden && t.scrollIntoView({
      behavior: "smooth", block: "nearest"
    }
    )
  }
  function E(e) {
    return e ? e.querySelector(".fc-inline-form") : null
  }
  function S(e) {
    if (e) {
      e.hidden = !0;
      var t = e.querySelector('[name="parent"]');
      t && (t.value = ""), L(e, ""), function (e) {
        if (!e)return;
        var t = e.closest(".fc-card"), n = t && t.querySelector(".fc-inline-list");
        if (n && e.previousElementSibling === n)return;
        n && n.parentElement.insertBefore(e, n.nextSibling)
      }(e)
    }
  }
  function L(e, t) {
    var n = e && e.querySelector(".fc-reply-bar");
    n && (n.textContent = t ? "回复 " + t: "", n.hidden = !t)
  }
  function x(e) {
    e && "TEXTAREA" === e.tagName && (e.style.height = "auto", e.style.height = e.scrollHeight + "px")
  }
  function k(e) {
    if ("1" !== e.dataset.busy) {
      var t = e.querySelector('[name="text"]');
      if (t && t.value.trim()) {
        var a = e.querySelector('[name="author"]'), i = e.querySelector('[name="mail"]');
        if ("1" === e.getAttribute("data-has-info") || a && a.value.trim() && i && i.value.trim()) {
          e.dataset.busy = "1";
          var r = e.querySelector(".fc-inline-send");
          r && (r.disabled = !0), m(0, "");
          var o = new URLSearchParams;
          o.set("cid", e.getAttribute("data-cid") || ""), o.set("permalink", e.getAttribute("data-permalink") || ""), o.set("type", "comment"), o.set("text", t.value);
          var c = e.querySelector('[name="_"]');
          c && o.set("_", c.value);
          var l = e.querySelector('[name="parent"]');
          o.set("parent", l && l.value ? l.value: "0"), "1" === e.getAttribute("data-listall") && o.set("listall", "1"), ["author", "mail", "url"].forEach(function (t) {
            var n = e.querySelector('[name="' + t + '"]'); n && o.set(t, n.value)
          }
          ), fetch(e.getAttribute("data-url"), {
            method: "POST", body: o, credentials: "same-origin"
          }
          ).then(function (e) {
            return e.json()
          }
          ).then(function (a) {
            if (a.error)m(0, a.error, !0); else if (function (e) {
              var t = {
                ts: Date.now()
              }; if (["author", "mail", "url"].forEach(function (n) {
                var a = e.querySelector('[name="' + n + '"]'); a && a.value.trim() && (t[n] = a.value.trim())
              }
              ), t.author && "1" !== e.getAttribute("data-owner")) {
                try {
                  localStorage.setItem("fc-commenter", JSON.stringify(t))
                } catch (e) {
                }
                be(), n()
              }
            }(e), t.value = "", function (e, t) {
              if (e && t) {
                var n = e.querySelector(".fc-inline-row"); if (n) {
                  var a = n.querySelector(".fc-inline-avatar"); a || ((a = document.createElement("img")).className = "fc-inline-avatar", a.alt = "", n.insertBefore(a, n.querySelector(".fc-inline-input"))), a.src = t
                }
              }
            }(e, a.avatar), a.waiting)m(0, "评论已提交，等待审核"); else {
              var i = e.closest(".fc-card"); S(e); var r = i && i.querySelector(".fc-inline-list"); "string" == typeof a.list && r && (r.innerHTML = a.list), g(i), m(0, "评论成功")
            }
          }
          ).catch (function () {
            m(0, "网络错误，请稍后重试", !0)
          }
          ).finally (function () {
            delete e.dataset.busy, r && (r.disabled = !1)
          }
          )
        } else !function (e) {
          q = e;
          var t = A || ((A = document.createElement("div")).className = "fc-guest-modal", A.hidden = !0, A.innerHTML = '<div class="fc-guest-modal-card"><p class="fc-guest-modal-title">填写评论者信息</p><input name="author" class="fc-inline-input" placeholder="昵称" autocomplete="off"><input name="mail" type="email" class="fc-inline-input" placeholder="邮箱" autocomplete="off"><input name="url" class="fc-inline-input" placeholder="网站（可选）" autocomplete="off"><div class="fc-guest-modal-actions"><button type="button" class="fc-guest-cancel">取消</button><button type="button" class="fc-guest-ok">确定</button></div></div>', document.body.appendChild(A), A.addEventListener("click", function (e) {
            e.target === A && M()
          }
          ), A.querySelector(".fc-guest-cancel").addEventListener("click", M), A.querySelector(".fc-guest-ok").addEventListener("click", I), A.addEventListener("keydown", function (e) {
            "Enter" === e.key && "INPUT" === e.target.tagName && (e.preventDefault(), I())
          }
          ), A), n = h();
          ["author", "mail", "url"].forEach(function (a) {
            var i = t.querySelector('[name="' + a + '"]'), r = e.querySelector('[name="' + a + '"]'); i.value = n[a] || r && r.value || ""
          }
          ), t.hidden = !1, t.querySelector('[name="author"]').focus()
        }(e)
      } else m(0, "请输入评论内容", !0)
    }
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest(".comment-btn"); if (t) {
      var n = t.closest(".fc-card"), a = E(n); if (a && !a.classList.contains("fc-inline-closed")) {
        if (a.hidden) {
          a.hidden = !1, w(n); var i = h(); ["author", "mail", "url"].forEach(function (e) {
            var t = a.querySelector('[name="' + e + '"]'); t && !t.value && i[e] && (t.value = i[e])
          }
          ); var r = a.querySelector('[name="text"]'); r && (r.focus(), x(r))
        } else S(a); g(n), b(n)
      }
    }
  }
  ), document.addEventListener("click", function (e) {
    var t = e.target.closest(".fc-action-dots"); if (t) {
      var n = t.closest(".fc-card"), a = n && n.querySelector(".fc-action-capsule"); if (a) {
        var i = !a.classList.contains("is-open"); document.querySelectorAll(".fc-action-capsule.is-open").forEach(function (e) {
          e.classList.remove("is-open")
        }
        ), i && a.classList.add("is-open")
      }
    }
  }
  ), document.addEventListener("click", function (e) {
    var t = e.target.closest(".fc-comments > li"); if (t && !e.target.closest("a")) {
      var n = t.getAttribute("data-coid"); if (n) {
        var a = t.closest(".fc-card"), i = E(a); if (i && !i.classList.contains("fc-inline-closed")) {
          var r = function (e) {
            var t = e.querySelector('[name="parent"]'); return t || ((t = document.createElement("input")).type = "hidden", t.name = "parent", e.appendChild(t)), t
          }(i); if (!i.hidden && r.value === n)return S(i), void g(a); i.hidden = !1, r.value = n, L(i, t.getAttribute("data-author")), t.parentElement.insertBefore(i, t.nextSibling); var o = i.querySelector('[name="text"]'); o && (o.focus(), x(o)), w(a), g(a), b(a)
        }
      }
    }
  }
  ), document.addEventListener("click", function (e) {
    var t = e.target.closest(".fc-inline-send"); if (t) {
      var n = t.closest(".fc-inline-form"); n && (e.preventDefault(), k(n))
    }
  }
  ), document.addEventListener("submit", function (e) {
    e.target.closest && e.target.closest(".fc-inline-form") && e.preventDefault()
  }
  ), document.addEventListener("input", function (e) {
    e.target.matches && e.target.matches('.fc-inline-form textarea[name="text"]') && x(e.target)
  }
  );
  var A = null, q = null;
  function M() {
    q = null, A && (A.hidden = !0)
  }
  function I() {
    if (q) {
      var e = A, t = {
        author: e.querySelector('[name="author"]').value.trim(), mail: e.querySelector('[name="mail"]').value.trim(), url: e.querySelector('[name="url"]').value.trim(), ts: Date.now()
      };
      if (t.author)if (t.mail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t.mail)) {
        try {
          localStorage.setItem("fc-commenter", JSON.stringify(t))
        } catch (e) {
        }
        be(), n(), ["author", "mail", "url"].forEach(function (e) {
          var n = q.querySelector('[name="' + e + '"]'); n && (n.value = t[e])
        }
        ), q.setAttribute("data-has-info", "1");
        var a = q;
        M(), k(a)
      } else e.querySelector('[name="mail"]').focus();
      else e.querySelector('[name="author"]').focus()
    } else M()
  }
  var T = null;
  function C() {
    document.querySelectorAll(".owo-box:not([hidden])").forEach(function (e) {
      e.hidden = !0; var t = e.parentElement.querySelector(".owo-trigger.active"); t && t.classList.remove("active")
    }
    )
  }
  function N(e) {
    var t = e.parentElement;
    if (t) {
      var n = t.getBoundingClientRect(), a = n.width;
      if (!(a <= 0)) {
        var i, r = e.offsetHeight, o = n.top, c = window.innerHeight - n.bottom;
        i = o >= r + 8 ? n.top - r - 8 : c >= r + 8 ? n.bottom + 8 : o >= c ? n.top - r - 8 : n.bottom + 8, i = Math.max(8, Math.min(i, window.innerHeight - r - 8)), e.style.width = a + "px", e.style.left = Math.max(8, Math.min(n.left, window.innerWidth - a - 8)) + "px", e.style.top = i + "px"
      }
    }
  }
  var P = function () {
    document.querySelectorAll(".owo-box:not([hidden])").forEach(N)
  };
  window.addEventListener("scroll", P, {
    passive: !0
  }
  ), window.addEventListener("resize", P), document.addEventListener("click", function (e) {
    var t, n = e.target.closest(".owo-trigger"); if (n) {
      var a = function (e) {
        return e.closest("form") || e.parentElement
      }(n), i = a && a.querySelector(".owo-box"); if (!i)return; var r = i.hidden; return C(), void (r && (i.hidden = !1, N(i), n.classList.add("active"), i.dataset.loaded || i.dataset.loading || (i.dataset.loading = "1", (t = n.getAttribute("data-owo"), T || (T = fetch(t).then(function (e) {
        if (!e.ok)throw new Error("HTTP " + e.status); return e.json()
      }
      ).catch (function (e) {
        throw T = null, e
      }
      )), T).then(function (e) {
        !function (e, t) {
          var n = Object.keys(t).filter(function (e) {
            var n = t[e]; return n && Array.isArray(n.container) && n.container.length
          }
          ); if (e.innerHTML = "", n.length) {
            if (n.length > 1) {
              var a = document.createElement("div"); a.className = "owo-tabs", n.forEach(function (e, t) {
                var n = document.createElement("button"); n.type = "button", n.className = "owo-tab" + (0 === t ? " active" : ""), n.textContent = e, a.appendChild(n)
              }
              ), e.appendChild(a)
            }
            var i = document.createElement("div"); i.className = "owo-pages", n.forEach(function (e, n) {
              var a = t[e], r = document.createElement("div"); r.className = "owo-page" + (0 === n ? " active" : ""), a.container.forEach(function (e) {
                if (e && e.text && e.icon) {
                  var t = document.createElement("button"); t.type = "button", t.className = "owo-item", t.innerHTML = e.icon, t.dataset.text = e.text, "image" !== a.type && (t.dataset.raw = "1"), r.appendChild(t)
                }
              }
              ), i.appendChild(r)
            }
            ), e.appendChild(i), n.length > 1 && e.querySelector(".owo-tabs").addEventListener("click", function (t) {
              var n = t.target.closest(".owo-tab"); if (n) {
                var a = Array.prototype.indexOf.call(n.parentElement.children, n); e.querySelectorAll(".owo-tab").forEach(function (e, t) {
                  e.classList.toggle("active", t === a)
                }
                ), e.querySelectorAll(".owo-page").forEach(function (e, t) {
                  e.classList.toggle("active", t === a)
                }
                )
              }
            }
            )
          } else e.innerHTML = '<div class="owo-empty">暂无表情</div>'
        }(i, e), i.dataset.loaded = "1", delete i.dataset.loading, N(i)
      }
      ).catch (function () {
        i.innerHTML = '<div class="owo-empty">表情加载失败，请重试</div>', delete i.dataset.loading, N(i)
      }
      ))))
    }
    var o = e.target.closest(".owo-item"); if (o) {
      var c = function (e) {
        var t = e.closest("form") || e.parentElement; if (!t)return null; var n = t.getAttribute("data-owo-target"); return n && t.querySelector(n) || t.querySelector('.fc-inline-input, textarea, input[type="text"], input:not([type])')
      }(o.closest(".owo-box")); !function (e, t) {
        if (e) {
          var n = e.selectionStart, a = e.selectionEnd; null == n && (n = e.value.length), null == a && (a = e.value.length), e.setRangeText ? e.setRangeText(t, n, a, "end") : e.value = e.value.slice(0, n) + t + e.value.slice(a), x(e), e.focus()
        }
      }(c, o.dataset.raw ? o.dataset.text: "{:" + o.dataset.text + ":}")
    } else e.target.closest(".owo-box") || C()
  }
  );
  var R = document.getElementById("fc-flink-modal"), O = document.getElementById("fc-flink-open");
  if (R && O) {
    var B = function () {
      R.hidden = !0
    };
    O.addEventListener("click", function () {
      R.hidden = !1
    }
    );
    var D = R.querySelector(".fc-flink-close");
    D && D.addEventListener("click", B), R.addEventListener("click", function (e) {
      e.target === R && B()
    }
    )
  }
  var H, j, W, _, F, z, V, U, J, Y, $, X, K, G, Q, Z, ee, te, ne, ae = document.getElementById("fc-search-modal"), ie = document.getElementById("fc-search-open");
  if (ae && ie) {
    var re = function () {
      ae.classList.remove("active")
    };
    ie.addEventListener("click", function () {
      ae.classList.add("active"); var e = ae.querySelector(".fc-search-input"); e && (e.value = "", requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          e.focus()
        }
        )
      }
      ))
    }
    );
    var oe = ae.querySelector(".fc-search-close");
    oe && oe.addEventListener("click", re), ae.addEventListener("click", function (e) {
      e.target === ae && re()
    }
    )
  }
  !function () {
    var e = document.getElementById("fc-vc-counter");
    if (e) {
      e.classList.contains("fc-vc-bottom-left") && document.body.classList.add("fc-has-counter"), e.querySelectorAll(".fc-vc-number").forEach(o);
      var t = parseInt(e.dataset.refresh, 10) || 0;
      if (t > 0 && e.dataset.endpoint) {
        var n = null, a = function () {
          fetch(e.dataset.endpoint, {
            cache: "no-store"
          }
          ).then(function (e) {
            return e.ok ? e.json() : null
          }
          ).then(function (t) {
            t && e.querySelectorAll(".fc-vc-number").forEach(function (e) {
              var n = parseInt(t[e.dataset.key], 10) || 0; String(n) !== e.dataset.value && (e.dataset.value = String(n), o(e))
            }
            )
          }
          ).catch (function () {
          }
          )
        }, i = function () {
          n || (n = setInterval(a, 1e3 * t))
        };
        i(), document.addEventListener("visibilitychange", function () {
          document.hidden ? n && (clearInterval(n), n = null) : (a(), i())
        }
        )
      }
    }
    function r(e) {
      var t = document.createElement("span");
      t.className = "fc-vc-strip";
      for (var n = 0; n < 10; n++) {
        var a = document.createElement("span");
        a.textContent = n, t.appendChild(a)
      }
      return t.style.transform = "translateY(-" + 10 * e + "%)", t
    }
    function o(e) {
      var t = String(parseInt(e.dataset.value, 10) || 0);
      e.innerHTML = "";
      for (var n = 0; n < t.length; n++) {
        var a = document.createElement("span");
        a.className = "fc-vc-digit", a.appendChild(r(0)), e.appendChild(a)
      }
      e.offsetWidth, e.querySelectorAll(".fc-vc-strip").forEach(function (e, n) {
        e.style.transform = "translateY(-" + 10 * parseInt(t[n], 10) + "%)"
      }
      )
    }
  }(), document.addEventListener("keydown", function (e) {
    "Escape" === e.key && (ae && ae.classList.contains("active") ? re() : !R || R.hidden ? !A || A.hidden ? document.querySelector(".owo-box:not([hidden])") ? C() : document.querySelectorAll(".fc-inline-form:not([hidden])").forEach(function (e) {
      S(e), g(e.closest(".fc-card"))
    }
    ) : M() : B())
  }
  ), H = ".fc-photo > img, .fc-detail-text img:not(.fc-owo-emoji), .fc-page-card img:not(.fc-owo-emoji)", j = null, W = null, _ = null, F = null, z = null, V = [], U = 0, J = 0, Y = 0, $ = !1, X = !1, K = !1, G = function (e) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="' + (- 1 === e ? "15 18 9 12 15 6" : "9 18 15 12 9 6") + '"/></svg>'
  }, Q = function () {
    var e = V[U];
    W.src = e ? e.currentSrc || e.src: "";
    var t = V.length < 2;
    _.hidden = t, F.hidden = t, z.hidden = t, t || (z.textContent = U + 1 + "/" + V.length), _.disabled = 0 === U, F.disabled = U === V.length - 1
  }, Z = function () {
    W.style.transition = "", W.style.transform = ""
  }, ee = function (e) {
    if (!K) {
      var t = U + e;
      if (!(t < 0 || t >= V.length)) {
        K = !0;
        var n = (j.clientWidth || 400) / 2, a = 1 === e ? - 1 : 1;
        W.style.transition = "transform .18s ease-in", W.style.transform = "translateX(" + a * n + "px)", setTimeout(function () {
          U = t, Q(), W.style.transition = "none", W.style.transform = "translateX(" + - a * n + "px)", W.offsetWidth, W.style.transition = "transform .22s ease-out", W.style.transform = "translateX(0)", K = !1
        }, 170)
      }
    }
  }, te = function (e) {
    j || ((j = document.createElement("div")).className = "lightbox", (W = document.createElement("img")).alt = "", (_ = document.createElement("button")).type = "button", _.className = "lightbox-nav lightbox-prev", _.setAttribute("aria-label", "上一张"), _.innerHTML = G(- 1), (F = document.createElement("button")).type = "button", F.className = "lightbox-nav lightbox-next", F.setAttribute("aria-label", "下一张"), F.innerHTML = G(1), (z = document.createElement("div")).className = "lightbox__counter", j.appendChild(W), j.appendChild(z), j.appendChild(_), j.appendChild(F), document.body.appendChild(j), j.addEventListener("pointerdown", function (e) {
      K || V.length < 2 || ($ = !0, X = !1, J = e.clientX, Y = e.clientY)
    }
    ), j.addEventListener("pointermove", function (e) {
      if ($ && !K) {
        var t = e.clientX - J, n = e.clientY - Y; if (Math.abs(n) > Math.abs(t) && Math.abs(n) > 60)$ = !1; else {
          var a = 0 === U && t > 0 || U === V.length - 1 && t < 0?.3 * t: t; W.style.transition = "none", W.style.transform = "translateX(" + a + "px)"
        }
      }
    }
    ), window.addEventListener("pointerup", function (e) {
      if ($) {
        $ = !1; var t = e.clientX - J, n = t < 0 ? 1 : - 1, a = 0 === U && - 1 === n || U === V.length - 1 && 1 === n; Math.abs(t) > 60 && !a ? (X = !0, ee(n)) : (W.style.transition = "transform .25s ease", W.style.transform = "translateX(0)")
      }
    }
    ), j.addEventListener("dragstart", function (e) {
      e.preventDefault()
    }
    ));
    var t = e.closest(".fc-card") || document, n = t.querySelector ? t.querySelector(".fc-gallery[data-images]") : null, a = [];
    if (n)try {
      a = JSON.parse(n.getAttribute("data-images") || "[]")
    } catch (e) {
      a = []
    }
    a.length ? (V = a.map(function (e) {
      return {
        src: e
      }
    }
    ), U = Math.max(0, a.indexOf(e.getAttribute("src")))) : (V = Array.prototype.slice.call(t.querySelectorAll(H)), U = Math.max(0, V.indexOf(e))), Z(), K = !1, Q(), j.classList.add("show"), document.documentElement.classList.add("lightbox-open")
  }, ne = function () {
    j && (j.classList.remove("show"), document.documentElement.classList.remove("lightbox-open"), Z())
  }, document.addEventListener("click", function (e) {
    var t = e.target.closest(".lightbox-nav"); if (t)ee(t.classList.contains("lightbox-prev") ? - 1 : 1); else {
      var n = e.target.closest(H); if (!n) {
        var a = e.target.closest(".fc-photo"); a && (n = a.querySelector("img"))
      }
      if (n)return e.preventDefault(), void te(n); e.target.closest(".lightbox") && (X ? X = !1 : ne())
    }
  }
  ), document.addEventListener("keydown", function (e) {
    j && j.classList.contains("show") && ("Escape" === e.key ? ne() : "ArrowLeft" === e.key ? ee(- 1) : "ArrowRight" === e.key && ee(1))
  }
  );
  var ce = "fc-video-history";
  function le() {
    try {
      var e = localStorage.getItem(ce), t = e ? JSON.parse(e) : {
      };
      return t && "object" == typeof t ? t: {
      }
    } catch (e) {
      return {
      }
    }
  }
  function se(e, t, n) {
    if (e) {
      var a = le();
      a[e] = {
        i: t || 0, t: Math.max(0, Math.round(n || 0)), ts: Date.now()
      };
      var i = Object.keys(a);
      i.length > 30 && (i.sort(function (e, t) {
        return (a[e].ts || 0) - (a[t].ts || 0)
      }
      ), i.slice(0, i.length - 30).forEach(function (e) {
        delete a[e]
      }
      )), function (e) {
        try {
          localStorage.setItem(ce, JSON.stringify(e))
        } catch (e) {
        }
      }(a)
    }
  }
  var de = [];
  function ue() {
    de.forEach(function (e) {
      if (e.el.isConnected)try {
        e.save()
      } catch (e) {
      }
    }
    ), de = de.filter(function (e) {
      return e.el.isConnected
    }
    )
  }
  window.fcVideoHistoryFlush = ue, window.addEventListener("pagehide", ue);
  var fe = function () {
    try {
      return !(!window.MediaSource || "function" != typeof MediaSource.isTypeSupported || !MediaSource.isTypeSupported('video/mp4; codecs="avc1.42E01E,mp4a.40.2"'))
    } catch (e) {
      return !1
    }
  }(), me = null;
  function ve(e) {
    return /\.m3u8(?:[?#&]|$)/i.test(String(e || ""))
  }
  function he(e, t, n) {
    if (n.fcHls) {
      try {
        n.fcHls.destroy()
      } catch (e) {
      }
      n.fcHls = null
    }
    var a = function (e) {
      if (n.fcHls) {
        try {
          n.fcHls.destroy()
        } catch (e) {
        }
        n.fcHls = null
      }
      if (e)try {
        n.notice.show = e
      } catch (e) {
      }
    }, i = function () {
      var i = window.Hls;
      if (i && i.isSupported()) {
        var r = new i({
          enableWorker: !0
        }
        ), o = 0;
        return n.fcHls = r, r.on(i.Events.ERROR, function (e, t) {
          if (t && t.fatal)if (t.type === i.ErrorTypes.NETWORK_ERROR) {
            if ((o += 1) > 3) {
              var n = t.response && t.response.code ? "HTTP " + t.response.code: "网络错误"; return void a("视频地址无法访问（" + n + "）")
            }
            try {
              r.startLoad()
            } catch (e) {
            }
          } else if (t.type === i.ErrorTypes.MEDIA_ERROR)try {
            r.recoverMediaError()
          } catch (e) {
          } else a("视频格式不支持或已失效")
        }
        ), r.on(i.Events.MANIFEST_PARSED, function () {
          if (o = 0, n.fcWantPlay && n.paused) {
            n.muted = !0; var e = n.play(); e && e.catch && e.catch (function () {
            }
            )
          }
        }
        ), r.attachMedia(e), void r.loadSource(t)
      }
      e.canPlayType && e.canPlayType("application/vnd.apple.mpegurl") ? e.src = t: a(window.Hls ? "当前浏览器不支持 m3u8 播放" : "播放组件加载失败")
    };
    window.Hls || !fe ? i() : function (e) {
      if (window.Hls)e();
      else if (me)me.push(e);
      else {
        me = [e];
        var t = document.createElement("script");
        t.src = (window.FC_LIB_URLS && window.FC_LIB_URLS.hls) || "https://registry.npmmirror.com/hls.js/1.6.15/files/dist/hls.min.js", t.onload = function () {
          var e = me || [];
          me = null, e.forEach(function (e) {
            e()
          }
          )
        }, t.onerror = function () {
          me = null
        }, document.head.appendChild(t)
      }
    }(i)
  }
  var pe = null;
  function ye(e) {
    return /\/tools\/mpd(?:[?#]|$)/i.test(String(e || "")) || /\.mpd(?:[?#&]|$)/i.test(String(e || ""))
  }
  function ge(e, t, n) {
    if (n.fcDash) {
      try {
        n.fcDash.reset()
      } catch (e) {
      }
      n.fcDash = null
    }
    var a = function (e) {
      if (n.fcDash) {
        try {
          n.fcDash.reset()
        } catch (e) {
        }
        n.fcDash = null
      }
      if (e)try {
        n.notice.show = e
      } catch (e) {
      }
    }, i = function () {
      var i = window.dashjs;
      if (i) {
        var r = i.MediaPlayer().create();
        n.fcDash = r, r.on("error", function () {
          a("视频地址无法访问或已失效")
        }
        ), r.on("canPlay", function () {
          if (n.fcWantPlay && n.paused) {
            n.muted = !0; var e = n.play(); e && e.catch && e.catch (function () {
            }
            )
          }
        }
        );
        try {
          r.initialize(e, t, !1)
        } catch (e) {
          a("视频格式不支持")
        }
        try {
          r.updateSettings({
            streaming: {
              buffering: {
                stableBufferTime: 60, bufferTimeAtTopQuality: 90, bufferTimeAtTopQualityLongForm: 180, longFormContentDurationThreshold: 600
              }
            }
          }
          )
        } catch (e) {
        }
      } else a("播放组件加载失败")
    };
    fe ? window.dashjs ? i() : function (e) {
      if (window.dashjs)e();
      else if (pe)pe.push(e);
      else {
        pe = [e];
        var t = document.createElement("script");
        t.src = (window.FC_LIB_URLS && window.FC_LIB_URLS.dash) || "https://cdn.bootcdn.net/ajax/libs/dashjs/4.7.4/dash.all.min.js", t.onload = function () {
          var e = pe || [];
          pe = null, e.forEach(function (e) {
            e()
          }
          )
        }, t.onerror = function () {
          pe = null
        }, document.head.appendChild(t)
      }
    }(i) : a("当前浏览器不支持 DASH 播放")
  }
  /* HTTPS 页面下归一化 http 媒体地址：本站同源转相对路径，外部站点升级为 https，避免 Mixed Content */
  function Ls(e) {
    if ("https:" !== location.protocol || !/^http:\/\//i.test(e || ""))return e;
    try {
      var t = new URL(e, location.href);
      return t.host === location.host ? t.pathname + t.search + t.hash : e.replace(/^http:/i, "https:")
    } catch (n) {
      return e
    }
  }
  function we() {
    window.APlayer && document.querySelectorAll(".aplayer").forEach(function (e) {
      if (!e.fcApInited) {
        if (e.dataset.api)return e.fcApInited = !0, void fetch(Ls(e.dataset.api)).then(function (e) {
          return e.json()
        }
        ).then(function (t) {
          if (e.isConnected) {
            var n = (Array.isArray(t) ? t: [t]).map(function (e) {
              return {
                name: e.name || e.title || "未命名曲目", artist: e.artist || e.author || "", url: Ls(e.url || ""), cover: Ls(e.pic || e.cover || ""), lrc: e.lrc || ""
              }
            }
            ).filter(function (e) {
              return e.url
            }
            ); if (n.length)try {
              var a = new APlayer({
                container: e, audio: n, lrcType: 3, loop: "none", preload: "metadata", mutex: !1
              }
              ); (window.aplayers = window.aplayers || []).push(a), a.audio && "function" == typeof window.fcMarkMediaStarted && a.audio.addEventListener("play", function () {
                window.fcMarkMediaStarted(a.audio)
              }
              )
            } catch (e) {
            } else if (e.isConnected && !e.querySelector(".fc-apierr")) {
              var i = document.createElement("div"); i.className = "fc-apierr", i.style.cssText = "padding:10px;font-size:12px;opacity:.75", i.textContent = "暂无可播放曲目", e.appendChild(i)
            }
          }
        }
        ).catch (function () {
          if (e.isConnected && !e.querySelector(".fc-apierr")) {
            var t = document.createElement("div"); t.className = "fc-apierr", t.style.cssText = "padding:10px;font-size:12px;opacity:.75", t.textContent = "音乐信息加载失败，请检查 Meting API 地址", e.appendChild(t)
          }
        }
        ); if (e.dataset.url) {
          e.fcApInited = !0; try {
            var t = new APlayer({
              container: e, audio: [{
                name: e.dataset.name || "未命名曲目", artist: e.dataset.artist || "", url: Ls(e.dataset.url), cover: Ls(e.dataset.cover || ""), lrc: e.dataset.lrc || ""
              }
              ], lrcType: e.dataset.lrc ? 3 : 0, loop: "none", preload: "metadata", mutex: !1
            }
            ); (window.aplayers = window.aplayers || []).push(t), t.audio && "function" == typeof window.fcMarkMediaStarted && t.audio.addEventListener("play", function () {
              window.fcMarkMediaStarted(t.audio)
            }
            )
          } catch (e) {
          }
        }
      }
    }
    ), window.Artplayer && (window.Artplayer.FULLSCREEN_WEB_IN_BODY = !0, document.querySelectorAll(".fc-video").forEach(function (e) {
      if (!e.fcVideoInited && e.dataset.url) {
        e.fcVideoInited = !0; try {
          var t = e.closest(".play-container"), n = t ? t.querySelectorAll(".video-tab") : [], a = (e.dataset.urls || e.dataset.url || "").split(/\n|&#10;/).map(function (e) {
            return Ls(e.trim())
          }
          ).filter(function (e) {
            return "" !== e
          }
          ), i = null; a.length > 1 && (i = function (t) {
            if (a[t] && t !== e.fcTabIndex) {
              if (e.fcTabIndex = t, n.forEach(function (e, n) {
                e.classList.toggle("active", n === t)
              }
              ), u.fcHls) {
                try {
                  u.fcHls.destroy()
                } catch (e) {
                }
                u.fcHls = null
              }
              if (u.fcDash) {
                try {
                  u.fcDash.reset()
                } catch (e) {
                }
                u.fcDash = null
              }
              u.option.type = ve(a[t]) ? "m3u8" : ye(a[t]) ? "mpd" : "", u.switchUrl(a[t]), u.fcWantPlay = !0; var i = u.play(); i && i.catch && i.catch (function () {
              }
              ); var r = t >= a.length - 1, o = e.querySelector(".art-icon-next"); o && (o.style.display = r ? "none" : "flex", o.parentElement && (o.parentElement.style.display = r ? "none" : "flex")), "function" == typeof p && p()
            }
          }, n.forEach(function (e, t) {
            e.addEventListener("click", function () {
              i(t)
            }
            )
          }
          )); var r = document.querySelector(".fc-detail-bar"), o = !!r && !r.classList.contains("fc-archive-bar"), c = Ls(a[0] || e.dataset.url || ""), l = function (e) {
            if (!e)return null; var t = le()[e]; return t && "number" == typeof t.t ? t: null
          }(c), s = l && l.i > 0 && l.i < a.length ? l.i: 0; a.length > 1 && (e.fcTabIndex = s); var d = /Android|iPhone|iPad|iPod|Mobile|Silk/i.test(navigator.userAgent), u = new Artplayer({
            container: e, url: Ls(a[s] || e.dataset.url), type: ve(Ls(a[s] || e.dataset.url)) ? "m3u8" : ye(Ls(a[s] || e.dataset.url)) ? "mpd" : "", customType: {
              m3u8: he, mpd: ge
            }, poster: e.dataset.pic || "", setting: !0, playbackRate: !0, fullscreen: !0, fullscreenWeb: o && !d, pip: o && !d, miniProgressBar: !0, mutex: !1, lang: "zh-cn", controls: a.length > 1 ? [{
              position: "left", index: 11, html: '<i class="art-icon art-icon-next hint--rounded hint--top" aria-label="下一集" style="display: flex;"><svg width="22" height="22" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" fill="currentColor"></path></svg></i>', click: function () {
                var t = (e.fcTabIndex || 0) + 1; t < a.length && i(t)
              }
            }
            ] : []
          }
          ); if (s > 0 && (n.forEach(function (e, t) {
            e.classList.toggle("active", t === s)
          }
          ), s >= a.length - 1)) {
            var f = e.querySelector(".art-icon-next"); f && (f.style.display = "none", f.parentElement && (f.parentElement.style.display = "none"))
          }
          l && l.t > 0 && u.once("ready", function () {
            try {
              u.currentTime = l.t
            } catch (e) {
            }
          }
          ); var m = e.closest(".play-player-wrapper"), v = function () {
            var t = e.classList.contains("vc-portrait") && !u.fullscreen && !u.fullscreenWeb && !e.fcLightbox; e.classList.toggle("vc-portrait-compact", t)
          }, h = function () {
            var t = u.template && u.template.$video; if (t && t.videoWidth && t.videoHeight) {
              var n = (t.videoWidth / t.videoHeight).toFixed(4); t.videoHeight > t.videoWidth ? (m && (m.style.setProperty("--vc-video-ratio", n), m.classList.add("vc-portrait")), e.classList.add("vc-portrait")) : (m && (m.classList.remove("vc-portrait"), m.style.removeProperty("--vc-video-ratio")), e.classList.remove("vc-portrait")), e.style.setProperty("--vc-video-ratio", n), v()
            }
          }, p = function () {
            var t = !e.fcLightbox && !u.fullscreen && !u.fullscreenWeb, n = "number" == typeof u.width && u.width > 0 ? u.width: e.clientWidth || 0, a = o && d && !e.classList.contains("vc-portrait"), i = n > 0 && n < 400 && !o; if (e.classList.remove("fc-controls-compact", "vc-hide-time", "vc-hide-volume"), t)if (i)e.classList.add("vc-hide-time"); else {
              var r = e.querySelector(".art-controls"), c = r && r.querySelector(".art-controls-left"), l = r && r.querySelector(".art-controls-right"); if (r && c && l) {
                var s = r.clientWidth - 8; c.scrollWidth + l.scrollWidth > s && (u.setting && u.setting.show && (u.setting.show = !1), e.classList.add("fc-controls-compact"), c.scrollWidth + l.scrollWidth > s && (o ? e.classList.add("vc-hide-volume") : e.classList.add("vc-hide-time")))
              }
            }
          }, y = u.template && u.template.$video; y && (y.videoWidth && h(), y.addEventListener("loadedmetadata", function () {
            h(), p()
          }
          )); var g = null, w = 0, b = null, E = !1, S = function () {
            if (g && (clearTimeout(g), g = null), b = null, w) {
              var e = w; w = 0; try {
                u.playbackRate = e
              } catch (e) {
              }
              u.notice && (u.notice.show = ""), setTimeout(function () {
                E = !1
              }, 800)
            }
          }; d && (e.addEventListener("touchstart", function (t) {
            if (t.touches && 1 === t.touches.length && !g && (o || e.fcLightbox)) {
              var n = u.template && u.template.$video; n && !n.paused && (b = {
                x: t.touches[0].clientX, y: t.touches[0].clientY
              }, g = setTimeout(function () {
                g = null; var e = u.template && u.template.$video; if (e && !e.paused) {
                  w = u.playbackRate || e.playbackRate || 1; try {
                    u.playbackRate = 3
                  } catch (e) {
                  }
                  E = !0, u.notice && (u.notice.show = "3 倍速播放中")
                }
              }, 450))
            }
          }, {
            passive: !0
          }
          ), e.addEventListener("touchmove", function (e) {
            if (b && e.touches && e.touches.length) {
              var t = e.touches[0].clientX - b.x, n = e.touches[0].clientY - b.y; t * t + n * n > 100 && S()
            }
          }, {
            passive: !0
          }
          ), e.addEventListener("touchend", S, {
            passive: !0
          }
          ), e.addEventListener("touchcancel", S, {
            passive: !0
          }
          ), e.addEventListener("contextmenu", function (e) {
            e.preventDefault()
          }
          ), e.addEventListener("click", function (e) {
            E && (E = !1, e.stopImmediatePropagation(), e.preventDefault())
          }, !0), u.on("pause", S), u.on("ended", S)); var L = function () {
            var t = u.template && u.template.$video; if (t && t.duration && isFinite(t.currentTime)) {
              var n = t.currentTime; (t.ended || n > t.duration - 2) && (n = t.duration), se(c, a.length > 1 && e.fcTabIndex || 0, n)
            }
          }, x = 0, k = 0; u.on("timeupdate", function () {
            var e = Date.now(); e - k >= 1e3 && (k = e, p()), e - x < 3e3 || (x = e, L())
          }
          ), u.on("pause", L), u.on("ended", L), de.push({
            el: e, save: L
          }
          ), u.on("ready", p), u.on("resize", p); var A = function () {
            e.classList.toggle("fc-arts", !!(u.fullscreen || u.fullscreenWeb || e.fcLightbox)), requestAnimationFrame(p), "function" == typeof e.fcSyncMask && e.fcSyncMask()
          }, q = function () {
            if (u.fullscreen || e.fcLightbox) {
              u.muted = !1; var t = u.template && u.template.$video; t && "function" == typeof window.fcMarkMediaStarted && window.fcMarkMediaStarted(t)
            } else e.classList.contains("vc-detail") || (u.muted = !0)
          }; u.on("fullscreen", function () {
            v(), A(), q()
          }
          ), u.on("fullscreenWeb", function () {
            v(), A()
          }
          ); var M = function (e) {
            "Escape" === e.key && I()
          }, I = function () {
            if (e.fcLightbox) {
              if (e.fcLightbox = !1, document.removeEventListener("keydown", M), e.fcLbParent) {
                try {
                  e.fcLbParent.insertBefore(e, e.fcLbNext)
                } catch (e) {
                }
                e.fcLbParent = null, e.fcLbNext = null
              }
              var t = document.querySelector(".fc-videolightbox"); t && t.classList.remove("show"), document.documentElement.classList.remove("lightbox-open"), A(), q()
            }
          }; if (o) {
            u.muted = !1, e.classList.add("vc-detail"), window.fcVideoAuto && document.querySelector(".fc-video") === e && u.on("ready", function () {
              var e = u.play(); e && e.catch && e.catch (function () {
              }
              )
            }
            ); var T = null, C = function () {
              e.classList.remove("vc-sticky"), m && (m.style.height = ""), T && (T.remove(), T = null)
            }; u.on("pause", C), e.fcStickyIO = new IntersectionObserver(function (t) {
              t.forEach(function (t) {
                t.isIntersecting && t.intersectionRatio >= .6 ? C() : !y || y.paused || u.fullscreen || u.fullscreenWeb || e.fcLightbox || d && e.classList.contains("vc-portrait") || !(t.boundingClientRect.top < 0) || function () {
                  if (!(e.classList.contains("vc-sticky") || u.fullscreen || u.fullscreenWeb || e.fcLightbox) && y && !y.paused) {
                    var t = e.getBoundingClientRect(); e.style.setProperty("--vc-sticky-w", Math.round(t.width) + "px"), e.style.setProperty("--vc-sticky-left", Math.round(t.left) + "px"), m && (m.style.height = m.offsetHeight + "px"), e.classList.add("vc-sticky"), T || ((T = document.createElement("button")).type = "button", T.className = "vc-sticky-close", T.setAttribute("aria-label", "关闭小窗"), T.innerHTML = "&times;", T.addEventListener("click", function (e) {
                      e.stopPropagation(), u.pause()
                    }
                    ), e.appendChild(T))
                  }
                }()
              }
              )
            }, {
              threshold: [0, .5, .6]
            }
            ), e.fcStickyIO.observe(m || e)
          } else {
            u.muted = !0, e.addEventListener("click", function (t) {
              e.fcLightbox || u.fullscreen || t.target && t.target.classList && t.target.classList.contains("fc-video-mask") || (t.stopPropagation(), u.paused ? (u.muted = !0, u.fcWantPlay = !0, u.play()) : function () {
                if (!e.fcLightbox) {
                  var t = document.querySelector(".fc-videolightbox"); t || ((t = document.createElement("div")).className = "fc-videolightbox", t.innerHTML = '<button type="button" class="fc-videolightbox-close" aria-label="关闭">&times;</button><div class="fc-videolightbox-box"></div>', document.body.appendChild(t), t.addEventListener("click", function (e) {
                    var n = e.target; (n === t || n.classList && n.classList.contains("fc-videolightbox-close")) && "function" == typeof t.fcClose && t.fcClose()
                  }
                  )), e.fcLbParent = e.parentNode, e.fcLbNext = e.nextSibling, e.fcLightbox = !0, t.querySelector(".fc-videolightbox-box").appendChild(e), t.classList.add("show"), document.documentElement.classList.add("lightbox-open"), t.fcClose = I, document.addEventListener("keydown", M), A(), q()
                }
              }())
            }, !0); var N = document.createElement("div"); N.className = "fc-video-mask", N.addEventListener("click", function (e) {
              e.stopPropagation(), u.muted = !0, u.fcWantPlay = !0; var t = u.play(); t && t.catch && t.catch (function () {
              }
              )
            }
            ); var P = function () {
              u.fullscreen || u.fullscreenWeb || e.fcLightbox ? N.parentNode && N.remove() : (y ? y.paused: u.paused) ? N.parentNode || e.appendChild(N) : N.parentNode && N.remove()
            }; if (["play", "pause", "ended", "ready"].forEach(function (e) {
              u.on(e, P)
            }
            ), e.fcSyncMask = P, P(), !window.fcMaskScrollBound) {
              window.fcMaskScrollBound = !0; var R = !1; window.addEventListener("scroll", function () {
                R || (R = !0, requestAnimationFrame(function () {
                  R = !1, document.querySelectorAll(".fc-video").forEach(function (e) {
                    "function" == typeof e.fcSyncMask && e.fcSyncMask()
                  }
                  )
                }
                ))
              }, {
                passive: !0
              }
              )
            }
            window.fcVideoAuto && (window.fcVideoAutoIO || (window.fcVideoAutoIO = new IntersectionObserver(function (e) {
              e.forEach(function (e) {
                var t = e.target, n = t.fcArt; if (n && !n.fullscreen && !t.fcLightbox) {
                  if (e.isIntersecting && e.intersectionRatio >= .5) {
                    n.muted = !0, n.fcWantPlay = !0; var a = n.play(); a && a.catch && a.catch (function () {
                    }
                    )
                  } else if (e.intersectionRatio < .5 && !n.paused) {
                    n.fcWantPlay = !1; try {
                      n.pause()
                    } catch (e) {
                    }
                  }
                  "function" == typeof t.fcSyncMask && t.fcSyncMask()
                }
              }
              )
            }, {
              threshold: [0, .5]
            }
            )), e.fcArt = u, window.fcVideoAutoIO.observe(e))
          }
          p()
        } catch (e) {
        }
      }
    }
    ))
  }
  function be() {
    var e = document.querySelector(".fc-profile-row");
    if (e && "1" === e.dataset.siteProfile)return;
    if (e) {
      var t = "", n = "";
      if (void 0 !== e.dataset.loginMail && null !== e.dataset.loginMail)t = e.dataset.loginName || "", n = e.dataset.loginAvatar || "";
      else {
        var a, i = h();
        if (i.author)t = i.author, i.mail && window.md5 && e.dataset.avatarPre && (n = e.dataset.avatarPre + window.md5(i.mail.toLowerCase()) + e.dataset.avatarSuf), (a = e.querySelector("a")) && (i.url ? (a.href = /^https?:\/\//i.test(i.url) ? i.url: "https://" + i.url, a.target = "_blank", a.rel = "noopener noreferrer") : (a.href = "javascript:;", a.removeAttribute("target"), a.removeAttribute("rel")));
        else t = e.dataset.defaultName || "", n = e.dataset.defaultAvatar || "", (a = e.querySelector("a")) && (a.href = "javascript:;", a.removeAttribute("target"), a.removeAttribute("rel"))
      }
      if (t || n) {
        if (t) {
          var r = e.querySelector("h4");
          r && (r.textContent = t)
        }
        if (n) {
          var o = e.querySelector("img");
          o && o.src !== n && (o.src = n, o.alt = t || o.alt)
        }
      }
    }
  }
  function Ee() {
    document.querySelectorAll(".fc-card-time span[data-time]").forEach(function (e) {
      var t = parseInt(e.getAttribute("data-time"), 10); if (!isNaN(t) && t > 0) {
        var n = function (e) {
          var t = Math.floor(Date.now() / 1e3) - e; if (isNaN(t) || t < 0)return ""; if (t < 60)return "刚刚"; if (t < 2592e3) {
            for (var n = [{
              label: "天前", value: 86400
            }, {
              label: "小时前", value: 3600
            }, {
              label: "分钟前", value: 60
            }
            ], a = 0; a < n.length; a++)if (t >= n[a].value)return Math.floor(t / n[a].value) + n[a].label; return Math.floor(t / 60) + "分钟前"
          }
          return new Intl.DateTimeFormat("zh-CN", {
            year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: !1
          }
          ).format(new Date(1e3 * e)).replace(/\//g, "-")
        }(t); n && (e.textContent = n)
      }
    }
    )
  }
  function Se(e) {
    window.Prism && (e || document).querySelectorAll(".fc-detail-text pre > code, .fc-text pre > code").forEach(function (e) {
      var t = e.parentElement; t && (t.classList.contains("line-numbers") || (t.classList.add("line-numbers"), /(^|\s)language-\w+/.test(e.className) && !t.querySelector(".line-numbers-rows") && Prism.highlightElement(e)), Le(e))
    }
    )
  }
  function Le(e) {
    var t = e && e.parentElement;
    if (t) {
      var n = t.parentElement;
      if (n && n.classList.contains("code-toolbar")) {
        var a = e.querySelector(".line-numbers-rows");
        if (a) {
          for (var i = n.children, r = i.length - 1; r >= 0; r--) {
            var o = i[r];
            o !== a && - 1 !== String(o.className || "").indexOf("line-numbers-rows") && n.removeChild(o)
          }
          a.parentElement !== n && n.appendChild(a), t.dataset.fcScrollBound || (t.dataset.fcScrollBound = "1", t.addEventListener("scroll", function () {
            var e = t.parentElement && t.parentElement.querySelector(".line-numbers-rows"); e && (e.style.transform = "translateY(" + t.scrollTop + "px)")
          }
          )), a.style.transform = "translateY(" + t.scrollTop + "px)"
        }
      }
    }
  }
  function xe(e) {
    window.Prism && (Se(e), (e || document).querySelectorAll(".fc-detail-text pre > code, .fc-text pre > code").forEach(function (e) {
      if (/(^|\s)language-(?:text|txt|plain|plaintext|none)\b/.test(e.className) && (e.className = e.className.replace(/\blanguage-(?:text|txt|plain|plaintext|none)\b/g, "").trim()), !/(^|\s)language-\w+/.test(e.className)) {
        var t = function (e) {
          var t = String(e || "").replace(/\r\n?/g, "\n").trim(); return t ? /^#!\/(?:usr\/bin\/env\s+)?(?:ba|z|k)?sh\b/.test(t) ? "bash" : /<\?php|<\?=|\$[A-Za-z_]\w*\s*=/.test(t) ? "php" : /\bSELECT\s+[\w*`"]|\bINSERT\s+INTO\b|\bUPDATE\s+\w+\s+SET\b|\bDELETE\s+FROM\b|\bCREATE\s+(?:TABLE|DATABASE|INDEX)\b|\bALTER\s+TABLE\b|\bDROP\s+TABLE\b/i.test(t) ? "sql" : /^\s*#include\s*[<"]/.test(t) || /\b(?:printf|scanf)\s*\(/.test(t) ? /iostream|\bstd::|\w+\s*<</.test(t) ? "cpp" : "c" : /^\s*(?:package\s+main|func\s+\w+\s*\()/m.test(t) || /:=/.test(t) ? "go" : /\bfn\s+\w+\s*\(|let\s+mut\s|\bprintln!|use\s+std::/.test(t) ? "rust" : /^\s*(?:public|private|protected)\s+(?:static\s+)?(?:final\s+)?(?:class|interface|void|String|int|boolean)\b/m.test(t) || /System\.out\.|^\s*import\s+java\./m.test(t) ? "java" : /^\s*(?:FROM\s+\S+\s+AS|RUN\s+\S|COPY\s+\S|ENTRYPOINT\s+\[|WORKDIR\s+\/)/m.test(t) ? "docker" : /^\s*(?:async\s+)?(?:def|class)\s+\w+[^\n]*:\s*(?:#.*)?$/m.test(t) || /^\s*(?:import\s+[\w.]+|from\s+[\w.]+\s+import\b)/m.test(t) || /^\s*print\s*\(/m.test(t) ? "python" : /^\s*(?:interface|type)\s+\w+\s*(?:<[^>]*>)?\s*(?:\{|=)/m.test(t) || /\b(?:const|let|var)\s+\w+\s*:\s*[A-Za-z_<>\[\]|.]+/m.test(t) ? "typescript" : /=>|\bfunction\b|\b(?:const|let|var)\s+\w+\s*=|\brequire\s*\(|document\.|console\.|module\.exports/.test(t) ? "javascript" : /^\s*@(?:media|import|keyframes|font-face|supports)\b/m.test(t) || /^\s*[.#\w\-\[\]:,>]+\s*\{[^{}]*:[^{}]*\}/m.test(t) ? "css" : /^\s*<\/?[a-z][\w:-]*(?:\s[^>]*)?>/im.test(t) ? "markup" : /^\s*[\[{][\s\S]*[\]}]\s*$/.test(t) && /"[^"]*"\s*:/.test(t) ? "json" : /^\s*[\w.-]+:\s+\S/m.test(t) && !/[;{}]/.test(t) ? "yaml" : /^\s*(?:npm|pnpm|yarn|npx|git|cd|ls|cat|curl|wget|echo|apt|brew|docker|ssh|scp|mkdir|rm|cp|mv|chmod|sudo|systemctl)\b/m.test(t) ? "bash" : /^\s*(?:query|mutation|fragment)\s+\w*\s*[({]/i.test(t) ? "graphql" : null: null
        }(e.textContent || ""); t && (e.classList.add("language-" + t), e.parentElement && e.parentElement.classList.add("language-" + t), Prism.highlightElement(e))
      }
    }
    ))
  }
  window.fcInitMedia = we, setInterval(function () {
    document.querySelector(".fc-card-time span[data-time]") && Ee()
  }, 3e4), window.fcInitPage = function () {
    !function () {
      for (var e = document.querySelectorAll(".fc-inline-form"), t = null, n = 0; n < e.length; n++)if ("1" !== e[n].getAttribute("data-owner") && e[n].querySelector('[name="author"]')) {
        t = e[n];
        break
      }
      if (t) {
        var a = {
        };
        ["author", "mail", "url"].forEach(function (e) {
          var n = t.querySelector('[name="' + e + '"]'); n && n.value.trim() && (a[e] = n.value.trim())
        }
        );
        var i = {
        };
        try {
          i = JSON.parse(localStorage.getItem("fc-commenter") || "{}") || {
          }
        } catch (e) {
        }
        if (a.author) {
          if (!(i.author === a.author && (i.mail || "") === (a.mail || "") && (i.url || "") === (a.url || "") && i.ts && Date.now() - i.ts <= v)) {
            a.ts = Date.now();
            try {
              localStorage.setItem("fc-commenter", JSON.stringify(a))
            } catch (e) {
            }
          }
        } else if (i.author)try {
          localStorage.removeItem("fc-commenter")
        } catch (e) {
        }
      }
    }(), be(), n(), Ee(), we();
    var e = document.getElementById("fc-loadmore");
    if (e) {
      var t = '<div class="fc-card fc-skeleton" aria-hidden="true"><div class="fc-sk-avatar"></div><div class="fc-sk-main"><div class="fc-sk-line" style="width:40%"></div><div class="fc-sk-line" style="width:25%"></div><div class="fc-sk-line" style="width:100%"></div><div class="fc-sk-line" style="width:88%"></div><div class="fc-sk-grid"><div class="fc-sk-cell"></div><div class="fc-sk-cell"></div><div class="fc-sk-cell"></div></div><div class="fc-sk-line" style="width:30%"></div></div></div>', a = function () {
        document.querySelectorAll(".fc-skeleton").forEach(function (e) {
          e.remove()
        }
        )
      }, i = function () {
        var n = e.getAttribute("data-next");
        n && "1" !== e.dataset.loading && (delete e.dataset.failed, e.dataset.loading = "1", e.textContent = "加载中..", function () {
          var e = document.getElementById("fc-list"); if (e && !e.querySelector(".fc-skeleton")) {
            var n = t + t; e.insertAdjacentHTML("beforeend", n)
          }
        }(), fetch(n, {
          credentials: "same-origin"
        }
        ).then(function (e) {
          return e.text()
        }
        ).then(function (t) {
          var n = (new DOMParser).parseFromString(t, "text/html"), i = document.getElementById("fc-list"), r = n.querySelectorAll("#fc-list .fc-card"); a(), r.forEach(function (e) {
            i.appendChild(document.adoptNode(e))
          }
          ); var c = n.getElementById("fc-loadmore"), l = c ? c.getAttribute("data-next") : ""; l ? (e.setAttribute("data-next", l), e.textContent = "加载更多..") : (e.removeAttribute("data-next"), e.textContent = "没有更多了"), o(), "function" == typeof window.fcInitMedia && window.fcInitMedia(), xe(document), Ee()
        }
        ).catch (function () {
          a(), e.textContent = "加载失败，点击重试", e.dataset.failed = "1"
        }
        ).finally (function () {
          delete e.dataset.loading, !e.dataset.failed && e.getAttribute("data-next") && e.getBoundingClientRect().top < window.innerHeight + 400 && i()
        }
        ))
      };
      if ("IntersectionObserver" in window) {
        window._fcLoader && window._fcLoader.disconnect();
        var r = new IntersectionObserver(function (e) {
          e.forEach(function (e) {
            e.isIntersecting && i()
          }
          )
        }, {
          rootMargin: "400px 0px"
        }
        );
        r.observe(e), window._fcLoader = r
      }
      e.addEventListener("click", i)
    }
    o(), u(), Se(document), xe(document);
    try {
      var c = JSON.parse(sessionStorage.getItem("fcListRestore") || "null");
      if (c && c.url === location.href && c.y > 0 && Date.now() - c.t < 18e5) {
        sessionStorage.removeItem("fcListRestore");
        var l = function () {
          return document.documentElement.scrollHeight - window.innerHeight < c.y
        }, s = function () {
          window.scrollTo(0, c.y)
        };
        if (l() && e) {
          var d = 0, f = function () {
            !l() || !e.getAttribute("data-next") || d++ > 30 ? s() : (i(), setTimeout(f, 120))
          };
          f()
        } else s()
      }
    } catch (e) {
    }
  }, window.Prism && Prism.hooks && Prism.hooks.add("complete", function (e) {
    e && e.element && Le(e.element)
  }
  ), document.addEventListener("DOMContentLoaded", function () {
    window.fcInitPage()
  }
  )
}(), window.addEventListener("pagehide", function () {
  try {
    document.getElementById("fc-list") && sessionStorage.setItem("fcListRestore", JSON.stringify({
      url: location.href, y: window.scrollY, t: Date.now()
    }
    ))
  } catch (e) {
  }
}
), function () {
  if (window.history && window.history.pushState && !1 !== window.fcPjaxEnabled) {
    var e = /\.(png|jpe?g|gif|webp|svg|ico|css|js|mjs|zip|rar|7z|tar|gz|mp3|mp4|m4a|wav|ogg|flac|avi|mkv|pdf|txt|xml|rss|json|woff2?|ttf|eot)(\?|#|$)/i, t = /(\/admin(\/|$)|\/login\b|\/logout\b|\/feed\b)/i, n = !1;
    document.addEventListener("submit", function (e) {
      var t = e.target; if (t && t.classList && t.classList.contains("fc-search-bar")) {
        e.preventDefault(); var n = t.querySelector('input[name="s"]'), a = n ? n.value.trim() : "", r = document.getElementById("fc-search-modal"); if (r && r.classList.remove("active"), a) {
          var o; try {
            var c = new URL(t.getAttribute("action") || "", location.href).href; o = new URL("?s=" + encodeURIComponent(a), c).href
          } catch (e) {
            return void t.submit()
          }
          i(o, !0)
        }
      }
    }
    ), document.addEventListener("click", function (n) {
      var a = n.target && n.target.closest ? n.target.closest("a") : null; a && function (n, a) {
        if (a.defaultPrevented || 0 !== a.button || a.metaKey || a.ctrlKey || a.shiftKey || a.altKey)return !1; if (n.target && "_self" !== n.target || n.hasAttribute("download"))return !1; var i, r = n.getAttribute("href"); if (!r || "#" === r.charAt(0) || /^(mailto|tel|javascript|data):/i.test(r))return !1; if (e.test(r) || t.test(r))return !1; try {
          i = new URL(r, location.href)
        } catch (e) {
          return !1
        }
        return i.origin === location.origin && (!i.hash || i.pathname + i.search !== location.pathname + location.search)
      }(a, n) && (n.preventDefault(), i(a.href, !0))
    }
    ), window.addEventListener("popstate", function () {
      i(location.href, !1)
    }
    ), history.replaceState({
      pjax: !0
    }, "", location.href)
  }
  function a(e) {
    var t = e.getAttribute("href") || e.getAttribute("src") || "";
    if (!t)return "";
    try {
      return new URL(t, location.href).href
    } catch (e) {
      return ""
    }
  }
  function i(e, t) {
    if (!n) {
      n = !0, "function" == typeof window.fcVideoHistoryFlush && window.fcVideoHistoryFlush();
      try {
        document.getElementById("fc-list") && sessionStorage.setItem("fcListRestore", JSON.stringify({
          url: location.href, y: window.scrollY, t: Date.now()
        }
        ))
      } catch (e) {
      }
      var i;
      (i = document.querySelector(".fc-page")) && (window.scrollTo(0, 0), Array.prototype.slice.call(i.children).forEach(function (e) {
        e.classList.contains("fc-header") || e.classList.contains("fc-profile") || e.remove()
      }
      ), i.insertAdjacentHTML("beforeend", '<div class="fc-pjax-skeleton" aria-hidden="true"><div class="fc-sk-bar"></div><div class="fc-card fc-skeleton"><div class="fc-sk-avatar"></div><div class="fc-sk-main"><div class="fc-sk-line" style="width:55%;height:18px"></div><div class="fc-sk-line" style="width:30%"></div><div class="fc-sk-grid"><div class="fc-sk-cell"></div><div class="fc-sk-cell"></div><div class="fc-sk-cell"></div></div><div class="fc-sk-line" style="width:100%"></div><div class="fc-sk-line" style="width:100%"></div><div class="fc-sk-line" style="width:72%"></div><div class="fc-sk-line" style="width:36%;margin-top:16px"></div></div></div></div>'));
      var r = function () {
        var e = {
        };
        return document.head.querySelectorAll('link[href], script[src], meta[name="referrer"]').forEach(function (t) {
          e["META" === t.tagName ? "meta:referrer" : a(t)] = !0
        }
        ), e
      }();
      fetch(e, {
        credentials: "same-origin"
      }
      ).then(function (e) {
        if (!e.ok)throw new Error(e.status); return e.text()
      }
      ).then(function (e) {
        var t = (new DOMParser).parseFromString(e, "text/html"); return function (e, t) {
          var n = []; return e.head.querySelectorAll('link[rel="stylesheet"], script[src], meta[name="referrer"]').forEach(function (e) {
            if ("META" !== e.tagName) {
              var i = a(e); i && !t[i] && (t[i] = !0, n.push(new Promise(function (t) {
                var n = document.createElement("LINK" === e.tagName ? "link" : "script"); "LINK" === e.tagName ? (n.rel = "stylesheet", n.href = i) : n.src = i, n.onload = n.onerror = t, setTimeout(t, 8e3), document.head.appendChild(n)
              }
              )))
            } else t["meta:referrer"] || (document.head.appendChild(document.importNode(e, !0)), t["meta:referrer"] = !0)
          }
          ), Promise.all(n)
        }(t, r).then(function () {
          return t
        }
        )
      }
      ).then(function (a) {
        var i = function (e) {
          var t = document.querySelector(".fc-page"), n = e.querySelector(".fc-page"); if (!t || !n)return !1; if ("undefined" != typeof aplayers)for (var a = 0; a < aplayers.length; a++)try {
            aplayers[a].destroy()
          } catch (e) {
          }
          document.querySelectorAll("video, audio").forEach(function (e) {
            if ("fc-bgm" !== e.id && !e.closest(".fc-cover"))try {
              e.pause()
            } catch (e) {
            }
          }
          ); var i = n.querySelector("#fc-topbar"); i && i.remove(); var r = n.querySelector(".fc-header"); r && r.remove(); var o = n.querySelector(".fc-profile"); return o && o.remove(), Array.prototype.forEach.call(document.documentElement.attributes, function (t) {
            0 !== t.name.indexOf("data-prismjs") || e.documentElement.hasAttribute(t.name) || document.documentElement.removeAttribute(t.name)
          }
          ), Array.prototype.forEach.call(e.documentElement.attributes, function (e) {
            0 === e.name.indexOf("data-prismjs") && document.documentElement.setAttribute(e.name, e.value)
          }
          ), document.title = e.title, Array.prototype.slice.call(t.children).forEach(function (e) {
            e.classList.contains("fc-header") || e.classList.contains("fc-profile") || e.remove()
          }
          ), Array.prototype.slice.call(n.children).forEach(function (e) {
            t.appendChild(document.adoptNode(e))
          }
          ), window.scrollTo(0, 0), !0
        }(a); if (i) {
          if (t && history.pushState({
            pjax: !0
          }, "", e), "function" == typeof window.fcInitPage && window.fcInitPage(), window.Prism) {
            var r = document.querySelector(".fc-page"); r && Prism.highlightAllUnder(r)
          }
          n = !1
        } else location.href = e
      }
      ).catch (function () {
        location.href = e
      }
      )
    }
  }
}();
!function () {
  "use strict";
  var c = new WeakSet;
  function u(card) {
    if (!card || c.has(card))return;
    c.add(card);
    var url = card.getAttribute("data-preview");
    if (!url)return;
    fetch("/tools/link-preview?url=" + encodeURIComponent(url), {
      credentials: "same-origin"
    }
    ).then(function (resp) {
      return resp.ok ? resp.json() : null
    }
    ).then(function (meta) {
      if (!meta || !meta.ok)return; var n = meta.title || meta.name || ""; if (n) {
        var r = card.querySelector(".fc-link-card-title"); r && (r.textContent = n, card.setAttribute("title", n))
      }
      var i = card.querySelector(".fc-link-card-desc"); if (i) {
        var o = meta.kind === "file" ? "文件下载" : (meta.description || ""); i.textContent = o
      }
      var a = card.querySelector(".fc-link-web-icon img"); if (a && meta.icon) {
        a.src = meta.icon; a.hidden = !1; a.onerror = function () {
          this.hidden = !0
        }
      }
      if (meta.kind === "file") {
        card.classList.remove("fc-link-web"); card.classList.add("fc-link-file"); var l = card.querySelector(".fc-link-card-action"); l && (l.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>')
      }
    }
    ).catch (function () {
    }
    )
  }
  function f() {
    document.querySelectorAll(".fc-link-card[data-preview]").forEach(u)
  }
  "loading" === document.readyState ? document.addEventListener("DOMContentLoaded", f) : f();
  "undefined" != typeof MutationObserver && new MutationObserver(f).observe(document.body, {
    childList: !0, subtree: !0
  }
  )
}();
