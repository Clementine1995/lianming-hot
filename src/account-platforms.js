import {sinaMedia} from './sina-media.js'

// 新平台只负责页面、路径和企业认证标识的解析。账号归属和正文准入由采集链共用。
const platforms=new Map([['sina-media',sinaMedia]])
export const platformFor=source=>platforms.get(source?.type)
export const accountPost=url=>[...platforms.values()].some(p=>p.isPost(url))
