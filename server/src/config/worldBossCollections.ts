// 世界 Boss 收藏册定义（与前端内置目录一致：4 Boss × 8 遗珍）
export interface BossCollectible { id: string; position: number; name: string; description: string; imagePath: string; }
export interface BossCollectionDef { id: string; name: string; epithet: string; title: { id: string; name: string; description: string; imagePath: string }; collectibles: BossCollectible[]; }
export const BOSS_COLLECTIONS: BossCollectionDef[] = [
  {
    id: "junhai", name: "钧海", epithet: "铁脊鳄皇",
    title: { id: "junhai_scholar", name: "铁脊镇渊", description: "完整登记铁脊鳄皇钧海的八件遗珍，让铁脊皇威为你镇守深渊。", imagePath: "/titles/world-boss-junhai.svg" },
    collectibles: [
      { id: "world_boss_junhai_01", position: 1, name: "铁脊断棘", description: "从鳄皇背脊脱落的沉重钢骨。", imagePath: "/world-boss/collectibles/junhai-01.webp" },
      { id: "world_boss_junhai_02", position: 2, name: "古舰铆钉", description: "早已锈蚀，却依然牢牢咬合的巨大铆钉。", imagePath: "/world-boss/collectibles/junhai-02.webp" },
      { id: "world_boss_junhai_03", position: 3, name: "鳄皇裂齿", description: "齿面留有咬碎深海岩层的磨痕。", imagePath: "/world-boss/collectibles/junhai-03.webp" },
      { id: "world_boss_junhai_04", position: 4, name: "沉舵残轮", description: "曾被钧海拖入海底的舰船舵轮残片。", imagePath: "/world-boss/collectibles/junhai-04.webp" },
      { id: "world_boss_junhai_05", position: 5, name: "黑潮甲片", description: "正面坚不可摧，内侧却布满精密潮纹。", imagePath: "/world-boss/collectibles/junhai-05.webp" },
      { id: "world_boss_junhai_06", position: 6, name: "锈海军章", description: "名字已不可辨认的旧舰队军章。", imagePath: "/world-boss/collectibles/junhai-06.webp" },
      { id: "world_boss_junhai_07", position: 7, name: "重渊锁环", description: "锁住过海兽，也锁住过一整艘战舰。", imagePath: "/world-boss/collectibles/junhai-07.webp" },
      { id: "world_boss_junhai_08", position: 8, name: "钧海核骨", description: "鳄皇脊柱深处用于传导力量的暗金骨核。", imagePath: "/world-boss/collectibles/junhai-08.webp" },
    ],
  },
  {
    id: "miguang", name: "弥光", epithet: "镜海蜇姬",
    title: { id: "miguang_stargazer", name: "镜海万象", description: "完整登记镜海蜇姬弥光的八件遗珍，于万千倒影中执掌唯一真星。", imagePath: "/titles/world-boss-miguang.svg" },
    collectibles: [
      { id: "world_boss_miguang_01", position: 1, name: "镜冠棱晶", description: "破裂于弥光星冠的棱晶，每个切面都收着一颗倒悬星辰。", imagePath: "/world-boss/collectibles/miguang-01.webp" },
      { id: "world_boss_miguang_02", position: 2, name: "蜇衣薄膜", description: "从镜海蜇衣边缘脱落的虹光薄膜，展开时仍保持女神披风的弧度。", imagePath: "/world-boss/collectibles/miguang-02.webp" },
      { id: "world_boss_miguang_03", position: 3, name: "星誓触须结", description: "一缕触须自然盘成的四芒誓结，中心珍珠会回应持有者的倒影。", imagePath: "/world-boss/collectibles/miguang-03.webp" },
      { id: "world_boss_miguang_04", position: 4, name: "逆光星砂", description: "只有背对光源时才会发亮的细砂。", imagePath: "/world-boss/collectibles/miguang-04.webp" },
      { id: "world_boss_miguang_05", position: 5, name: "幻身浮囊", description: "轻摇便会映出弥光短暂存在的幻身，合拢手掌后便消散。", imagePath: "/world-boss/collectibles/miguang-05.webp" },
      { id: "world_boss_miguang_06", position: 6, name: "弥光虹片", description: "颜色永远比观察者的视线慢半拍。", imagePath: "/world-boss/collectibles/miguang-06.webp" },
      { id: "world_boss_miguang_07", position: 7, name: "镜海泪滴", description: "一滴不会蒸发、也不会融入海水的清液。", imagePath: "/world-boss/collectibles/miguang-07.webp" },
      { id: "world_boss_miguang_08", position: 8, name: "万象星核", description: "弥光收束万千倒影的主星核，熄灭后仍映照不存在的天空。", imagePath: "/world-boss/collectibles/miguang-08.webp" },
    ],
  },
  {
    id: "sereia", name: "瑟芮雅", epithet: "美人鱼女王",
    title: { id: "sereia_tidebreaker", name: "绯潮君临", description: "完整登记美人鱼女王瑟芮雅的八件遗珍，获授绯潮王庭的无上冠冕。", imagePath: "/titles/world-boss-sereia.svg" },
    collectibles: [
      { id: "world_boss_sereia_01", position: 1, name: "绯潮王冠碎片", description: "仍带着女王体温的血珊瑚冠片，中央珍珠封存着王庭潮声。", imagePath: "/world-boss/collectibles/sereia-01.webp" },
      { id: "world_boss_sereia_02", position: 2, name: "静默歌鳞", description: "离开歌喉后仍会随潮声轻颤，贴近耳畔便能听见沉船者的梦。", imagePath: "/world-boss/collectibles/sereia-02.webp" },
      { id: "world_boss_sereia_03", position: 3, name: "女王的潮红耳坠", description: "一滴凝固的绯潮，被瑟芮雅佩戴时会随歌声明灭。", imagePath: "/world-boss/collectibles/sereia-03.webp" },
      { id: "world_boss_sereia_04", position: 4, name: "断弦海琴", description: "王庭海琴在围猎中折断，残弦仍会自行奏响魅惑前奏。", imagePath: "/world-boss/collectibles/sereia-04.webp" },
      { id: "world_boss_sereia_05", position: 5, name: "女王贝甲", description: "以月白巨贝与王庭金饰制成的女王战甲，残留着绯潮魔力。", imagePath: "/world-boss/collectibles/sereia-05.webp" },
      { id: "world_boss_sereia_06", position: 6, name: "赤浪披纱", description: "遇水不会浸湿，展开时会化作一段环绕持有者的赤色浪潮。", imagePath: "/world-boss/collectibles/sereia-06.webp" },
      { id: "world_boss_sereia_07", position: 7, name: "潮誓指环", description: "内圈刻着已经无人能够读懂的人鱼王庭古誓。", imagePath: "/world-boss/collectibles/sereia-07.webp" },
      { id: "world_boss_sereia_08", position: 8, name: "绯歌心晶", description: "凝固在最后一个音节里的心形潮晶，依然按照女王的心跳搏动。", imagePath: "/world-boss/collectibles/sereia-08.webp" },
    ],
  },
  {
    id: "wumo", name: "鲲", epithet: "垂天之影",
    title: { id: "wumo_watchkeeper", name: "北冥垂天", description: "完整登记垂天之影鲲的八件遗珍，与远古巨影一同巡游天海。", imagePath: "/titles/world-boss-wumo.svg" },
    collectibles: [
      { id: "world_boss_wumo_01", position: 1, name: "垂天鳞", description: "一片便能覆住小舟的玄蓝巨鳞，边缘映着云海微光。", imagePath: "/world-boss/collectibles/wumo-01.webp" },
      { id: "world_boss_wumo_02", position: 2, name: "云海鳍骨", description: "支撑巨鲲长鳍的轻质骨节，离水后仍悬浮不落。", imagePath: "/world-boss/collectibles/wumo-02.webp" },
      { id: "world_boss_wumo_03", position: 3, name: "星潮须羽", description: "从鲲须末端脱落的羽状薄片，会指向夜空最深处。", imagePath: "/world-boss/collectibles/wumo-03.webp" },
      { id: "world_boss_wumo_04", position: 4, name: "北冥浮砂", description: "随巨鲲一同升上海面的深海砂，静置时会缓慢上浮。", imagePath: "/world-boss/collectibles/wumo-04.webp" },
      { id: "world_boss_wumo_05", position: 5, name: "沧溟玄珠", description: "封存北冥潮声的玄色宝珠，贴近耳畔可听见撼天长鸣。", imagePath: "/world-boss/collectibles/wumo-05.webp" },
      { id: "world_boss_wumo_06", position: 6, name: "吞潮鸣囊", description: "巨鲲长鸣时震动的潮囊残片，轻触便令水面泛起环波。", imagePath: "/world-boss/collectibles/wumo-06.webp" },
      { id: "world_boss_wumo_07", position: 7, name: "天海鳍图", description: "半透明鳍膜上的脉络，恰似贯通天空与深海的古图。", imagePath: "/world-boss/collectibles/wumo-07.webp" },
      { id: "world_boss_wumo_08", position: 8, name: "鲲元心核", description: "远古巨鲲巡游北冥的力量结晶，内部仍有潮汐般的搏动。", imagePath: "/world-boss/collectibles/wumo-08.webp" },
    ],
  },
];
export const COLLECTIBLE_BY_ID = new Map(BOSS_COLLECTIONS.flatMap((b) => b.collectibles.map((c) => [c.id, { bossId: b.id, item: c }])));
