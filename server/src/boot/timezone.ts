// 必须在任何其它模块之前被 import：
// 数据库里的 `timestamp without time zone` 全部按 UTC 存储（pg 驱动以本地时区偏移绑定参数、
// 以 UTC 落库），若进程时区不是 UTC，读回的时间会比真实时刻偏移一个时区，
// SQL 里的 now() 也会与库中时间错位，导致赛事赛程晚 8 小时激活 / 结算。
process.env.TZ = 'UTC';

export {};
