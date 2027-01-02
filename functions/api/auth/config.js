/**
 * GET /api/auth/config
 * 告诉前端当前启用了哪些登录方式。
 * 评论区仅使用 GitHub OAuth。
 */
import { githubCredentials, json } from '../_lib/auth';

export async function onRequestGet(context) {
  const env = context.env || {};
  return json({
    github: githubCredentials(env).configured,
    password: false
  });
}
