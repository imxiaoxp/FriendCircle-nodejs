'use strict';

/* 用户改昵称/邮箱时同步其动态与评论的作者快照。
   历史安装生成的评论可能没有 uid 字段，此时按邮箱匹配并补写 uid。 */

function sameMail(a, b) {
  const x = String(a || '').trim().toLowerCase();
  const y = String(b || '').trim().toLowerCase();
  return !!x && x === y;
}

function ownsLegacyComment(comment, user, extraMails) {
  if (!comment || !user) return false;
  /* 仅对确实缺失 uid 的历史评论兜底；uid=0 的游客评论不参与 */
  if (comment.uid !== undefined && comment.uid !== null && comment.uid !== '') return false;
  const mails = [user.mail].concat(extraMails || []).filter(Boolean);
  return mails.some(function (m) { return sameMail(comment.mail, m); });
}

function syncUserContent(state, user, nickname, mail, extraMails) {
  if (!user || !state) return;
  const uid = Number(user.uid);
  (state.posts || []).forEach(function (p) {
    if (Number(p.uid) === uid) {
      p.author = nickname;
      if (mail !== undefined) p.mail = mail;
    }
  });
  (state.comments || []).forEach(function (c) {
    const byUid = c.uid !== undefined && c.uid !== null && c.uid !== '' && Number(c.uid) === uid;
    const legacy = !byUid && ownsLegacyComment(c, user, extraMails);
    if (byUid || legacy) {
      c.author = nickname;
      if (mail !== undefined) c.mail = mail;
      if (legacy) c.uid = uid;
    }
  });
}

module.exports = {
  sameMail,
  ownsLegacyComment,
  syncUserContent
};
