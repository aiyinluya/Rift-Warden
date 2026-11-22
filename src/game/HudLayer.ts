import Phaser from "phaser";
import {
  GAME_WIDTH,
  GAME_HEIGHT,
  RUN_DURATION_SEC,
  ZONES,
  difficultyOf,
  COMBO_SHOW_MIN,
  EVO_MAX_LEVEL,
} from "./config";
import { PALETTE, RARITY, UI, textStyle, pixelTextStyle, panelTexture } from "./theme";
import { WEAPONS, EVOLUTIONS } from "./data/weapons";
import { PASSIVES } from "./data/passives";
import type { HudSnapshot, UpgradeChoice } from "./types";
import { toggleFullscreen } from "./Fullscreen";

/** 小地图每帧绘制数据（世界坐标，由 GameScene 注入） */
export interface MinimapData {
  world: { w: number; h: number };
  cam: { x: number; y: number; w: number; h: number };
  /** 视口归属玩家的位置（该份地图的主点） */
  self: { x: number; y: number };
  /** 主点颜色：P1 金 / P2 青；队友点自动取对比色，两份地图上两人颜色全局一致 */
  selfColor?: number;
  /** 队友位置（存活时） */
  mate?: { x: number; y: number } | null;
  boss: { x: number; y: number } | null;
  props: { x: number; y: number; kind: string }[];
}

/** HUD 布局常量（1280×720 设计分辨率） */
const HUD_DEPTH = 50;
const MM_W = 196;
const MM_H = 128;
const XP_BAR_H = 14;
const SLOT = 44;

function iconFor(id: string): string {
  if (EVOLUTIONS[id]) return `icon_${EVOLUTIONS[id].from}`;
  return `icon_${id}`;
}

export class HudLayer {
  private scene: Phaser.Scene;
  private hpFill!: Phaser.GameObjects.Rectangle;
  /** 血条受击残影：黄色拖尾停在刚损失的血量位置，几帧内追上主条 */
  private hpGhost!: Phaser.GameObjects.Rectangle;
  private hpGhostTarget = 268;
  private hpText!: Phaser.GameObjects.Text;
  private comboText!: Phaser.GameObjects.Text;
  private comboShown = 0;
  private xpFill!: Phaser.GameObjects.Rectangle;
  private xpGlow!: Phaser.GameObjects.Image;
  private levelText!: Phaser.GameObjects.Text;
  private timerText!: Phaser.GameObjects.Text;
  private progressFill!: Phaser.GameObjects.Rectangle;
  private killsText!: Phaser.GameObjects.Text;
  private goldText!: Phaser.GameObjects.Text;
  private goldIcon!: Phaser.GameObjects.Image;
  private slotBar!: Phaser.GameObjects.Container;
  private bossBar!: Phaser.GameObjects.Container;
  private bossFill!: Phaser.GameObjects.Rectangle;
  private bossName!: Phaser.GameObjects.Text;
  private overlay: Phaser.GameObjects.Container | null = null;
  /** P2 局部升级卡容器（p2hud 标记豁免 cam2 忽略；对齐相机随分屏/合并切换） */
  private p2Overlay: Phaser.GameObjects.Container | null = null;
  private p2KeyHandler?: (e: KeyboardEvent) => void;
  private keyHandler?: (e: KeyboardEvent) => void;
  private dangerVignette!: Phaser.GameObjects.Image;
  /** P2 的低血红晕：与 P1 同款，分屏时渲染在 cam2（p2hud 豁免 ignore） */
  private dangerVignette2!: Phaser.GameObjects.Image;
  private minimapGfx!: Phaser.GameObjects.Graphics;
  /** P2 的 HUD：血条面板（与 P1 同款）+ 分屏时右半屏的小地图 */
  private p2Panel!: Phaser.GameObjects.Container;
  private p2HpFill!: Phaser.GameObjects.Rectangle;
  private p2HpGhost!: Phaser.GameObjects.Rectangle;
  private p2HpText!: Phaser.GameObjects.Text;
  private p2GhostTarget = 268;
  private p2MapPanel!: Phaser.GameObjects.Image;
  private p2MapGfx!: Phaser.GameObjects.Graphics;
  /** 局部经验条（跟在各自血条面板正下方）：P1 左、P2 右镜像，双人专用 */
  private p1XpGroup!: Phaser.GameObjects.Container;
  private p1XpFill!: Phaser.GameObjects.Rectangle;
  private p1LvBadge!: Phaser.GameObjects.Text;
  private p2XpGroup!: Phaser.GameObjects.Container;
  private p2XpFill!: Phaser.GameObjects.Rectangle;
  private p2LvBadge!: Phaser.GameObjects.Text;
  /** P2 的武器/被动图标栏（右半屏底部，p2hud 标记） */
  private slotBarP2!: Phaser.GameObjects.Container;
  /** 双人模式隐藏的底部全宽经验条对象组（单人保留原样） */
  private xpBarParts: (Phaser.GameObjects.GameObject &
    Phaser.GameObjects.Components.Visible)[] = [];
  private coopMode = false;
  private progressBg!: Phaser.GameObjects.Rectangle;
  private timerPanel!: Phaser.GameObjects.Image;
  /** 分屏布局：计时器收进左半屏；P1/P2 专属区固定不动 */
  private splitLayout = false;
  private lastGold = -1;
  private lastXp = -1;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.bakeTextures();
    this.build();
    // 模态容器保持世界空间（容器内按钮才能正确命中指针），
    // 每帧把容器原点平移到摄像机滚动位置，实现视觉上的屏幕固定。
    // 不能用 Container.setScrollFactor(0)：Phaser 3.80 下 fixed 容器内
    // 交互子对象的命中坐标会错位，导致鼠标点不到升级卡/暂停按钮。
    scene.events.on(Phaser.Scenes.Events.UPDATE, () => {
      if (this.overlay) {
        const cam = scene.cameras.main;
        this.overlay.setPosition(cam.scrollX, cam.scrollY);
      }
      // P2 局部升级卡：对齐归属相机（分屏跟 cam2、合并跟主相机），外层 shift
      // 让卡片屏幕位置恒定在右半屏中心；同时维护主相机的忽略状态（幂等位运算）
      if (this.p2Overlay) {
        const cams = scene.cameras;
        const main = cams.main;
        const c2 = this.splitLayout && cams.cameras.length > 1
          ? cams.cameras[1]
          : main;
        const shift = this.splitLayout ? 0 : GAME_WIDTH / 2;
        this.p2Overlay.setPosition(c2.scrollX + shift, c2.scrollY);
        const go = this.p2Overlay as unknown as { cameraFilter: number };
        if (this.splitLayout) {
          if ((go.cameraFilter & main.id) === 0) main.ignore(this.p2Overlay);
        } else {
          go.cameraFilter &= ~main.id;
        }
      }
      // 血条残影逐帧回缩：受伤瞬间主条立刻下降，残影慢半拍追上
      if (this.hpGhost) {
        const gap = this.hpGhost.width - this.hpGhostTarget;
        if (gap > 0.4) {
          this.hpGhost.width = this.hpGhostTarget + gap * 0.86;
        } else {
          this.hpGhost.width = this.hpGhostTarget;
        }
      }
      if (this.p2HpGhost) {
        const gap2 = this.p2HpGhost.width - this.p2GhostTarget;
        if (gap2 > 0.4) {
          this.p2HpGhost.width = this.p2GhostTarget + gap2 * 0.86;
        } else {
          this.p2HpGhost.width = this.p2GhostTarget;
        }
      }
    });
  }

  get isPanelOpen(): boolean {
    return this.overlay !== null;
  }

  /** 烘焙本 HUD 用到的全部面板纹理（同规格只画一次） */
  private bakeTextures(): void {
    const s = this.scene;
    panelTexture(s, "hud_panel", 300, 52, { radius: 10 });
    panelTexture(s, "hud_timer", 190, 54, { radius: 12 });
    panelTexture(s, "hud_minimap", MM_W + 12, MM_H + 12, { radius: 12 });
    panelTexture(s, "hud_chip", 108, 34, { radius: 9 });
    panelTexture(s, "hud_slot", SLOT, SLOT, { radius: 10, border: "#4a5a8ccc" });
    panelTexture(s, "modal_panel", 460, 400, { radius: 18, border: "#5a6ac4cc" });
    panelTexture(s, "result_panel", 620, 560, { radius: 18, border: "#5a6ac4cc" });
    panelTexture(s, "banner", 520, 64, { radius: 14, border: "#ff5a8a99" });
    // 升级卡由稀有度色描边，面板自带边框关闭，避免双层
    panelTexture(s, "upgrade_card", UI.cardW, UI.cardH,
      { radius: 16, border: "transparent", borderInner: "transparent" });
  }

  private fixed<T extends Phaser.GameObjects.GameObject>(o: T): T {
    (o as unknown as Phaser.GameObjects.Components.ScrollFactor).setScrollFactor(0);
    return o;
  }

  private build(): void {
    const s = this.scene;
    // ── 左上：P1 专属区（血条面板 + 小地图 + 芯片），合并/分屏都不动 ──
    // 两行式：上行数字（落在深色面板上，绝不遮挡血条本体），
    // 下行血条。此前把数字垫片盖在条尾，满血看起来像没满。
    this.fixed(s.add.image(16, 14, "hud_panel").setOrigin(0, 0).setDepth(HUD_DEPTH));
    this.hpText = s.add.text(302, 30, "", pixelTextStyle(11, "#ffffff"))
      .setOrigin(1, 0.5).setDepth(HUD_DEPTH + 4);
    this.hpText.setStroke("#12060c", 3);
    s.add.text(30, 30, "P1",
      textStyle(11, PALETTE.textDim)).setOrigin(0, 0.5).setDepth(HUD_DEPTH + 4);
    // 血条：外框 + 受击残影（垫底）+ 主条 + 顶部高光
    s.add.rectangle(30, 40, 272, 16, 0x0a0e1e, 0.9)
      .setOrigin(0, 0).setStrokeStyle(1, 0x3a4a7a).setDepth(HUD_DEPTH + 1);
    this.hpGhost = s.add.rectangle(32, 42, 268, 12, 0xffd7a0, 0.85)
      .setOrigin(0, 0).setDepth(HUD_DEPTH + 1);
    this.hpFill = s.add.rectangle(32, 42, 268, 12, Number(PALETTE.hp.replace("#", "0x")))
      .setOrigin(0, 0).setDepth(HUD_DEPTH + 2);
    s.add.rectangle(32, 42, 268, 3, 0xffffff, 0.22)
      .setOrigin(0, 0).setDepth(HUD_DEPTH + 3);

    // P1 小地图：血条面板正下方（内容绘制原点 = 面板 + (6,22)）
    s.add.image(16, 74, "hud_minimap").setOrigin(0, 0).setDepth(HUD_DEPTH);
    this.minimapGfx = s.add.graphics().setDepth(HUD_DEPTH + 1);

    // P1 击杀 / 金币芯片：小地图正下方（固定布局，不随分屏切换）
    const chipY = 74 + MM_H + 12 + 20;
    s.add.image(224, chipY, "hud_chip").setOrigin(1, 0.5).setDepth(HUD_DEPTH);
    this.goldIcon = s.add.image(224 - 96, chipY, "gold")
      .setScale(1.25).setDepth(HUD_DEPTH + 1);
    this.goldText = s.add.text(224 - 84, chipY, "0",
      pixelTextStyle(11, PALETTE.gold)).setOrigin(0, 0.5).setDepth(HUD_DEPTH + 1);
    s.add.image(224 - 112, chipY, "hud_chip").setOrigin(1, 0.5).setDepth(HUD_DEPTH);
    this.killsText = s.add.text(224 - 122, chipY, "",
      textStyle(15, PALETTE.textDim)).setOrigin(1, 0.5).setDepth(HUD_DEPTH + 1);

    // ── 顶部中央：计时 + 整局进度（分屏时收进左半屏，见 setSplitLayout）──
    this.timerPanel = s.add.image(GAME_WIDTH / 2 - 95, 10, "hud_timer").setOrigin(0, 0).setDepth(HUD_DEPTH);
    this.timerText = s.add.text(GAME_WIDTH / 2, 26, "00:00",
      pixelTextStyle(18, PALETTE.text)).setOrigin(0.5).setDepth(HUD_DEPTH + 1);
    this.progressBg = s.add.rectangle(GAME_WIDTH / 2 - 80, 50, 160, 5, 0x0a0e1e, 0.9)
      .setOrigin(0, 0).setDepth(HUD_DEPTH + 1);
    this.progressFill = s.add.rectangle(GAME_WIDTH / 2 - 80, 50, 0, 5, 0x9d8cff)
      .setOrigin(0, 0).setDepth(HUD_DEPTH + 2);

    // ── P2 生命面板：与 P1 完全同款，固定在右半屏右上（P1 的镜像）。
    // 打 p2hud 标记：分屏相机不对其 ignore，主相机在分屏时忽略它 ──
    this.p2Panel = s.add.container(GAME_WIDTH - 16 - 284, 14)
      .setDepth(HUD_DEPTH).setVisible(false);
    this.p2Panel.setData("p2hud", true);
    const p2bg = s.add.image(0, 0, "hud_panel").setOrigin(0, 0);
    this.p2HpText = s.add.text(286, 16, "", pixelTextStyle(11, "#ffffff"))
      .setOrigin(1, 0.5);
    this.p2HpText.setStroke("#12060c", 3);
    const p2Label = s.add.text(14, 16, "P2",
      textStyle(11, PALETTE.textDim)).setOrigin(0, 0.5);
    const p2BarBg = s.add.rectangle(14, 26, 272, 16, 0x0a0e1e, 0.9)
      .setOrigin(0, 0).setStrokeStyle(1, 0x3a4a7a);
    this.p2HpGhost = s.add.rectangle(16, 28, 268, 12, 0xffd7a0, 0.85)
      .setOrigin(0, 0);
    this.p2HpFill = s.add.rectangle(16, 28, 268, 12,
      Number(PALETTE.hp.replace("#", "0x"))).setOrigin(0, 0);
    const p2Shine = s.add.rectangle(16, 28, 268, 3, 0xffffff, 0.22)
      .setOrigin(0, 0);
    this.p2Panel.add([p2bg, this.p2HpText, p2Label, p2BarBg,
      this.p2HpGhost, this.p2HpFill, p2Shine]);

    // ── P2 小地图：固定在 P2 面板正下方（镜像 P1 布局）──
    this.p2MapPanel = s.add.image(GAME_WIDTH - 16 - (MM_W + 12), 74, "hud_minimap")
      .setOrigin(0, 0).setDepth(HUD_DEPTH).setVisible(false);
    this.p2MapPanel.setData("p2hud", true);
    this.p2MapGfx = s.add.graphics().setDepth(HUD_DEPTH + 1).setVisible(false);
    this.p2MapGfx.setData("p2hud", true);

    // ── 局部经验条：跟在各自血条面板正下方（双人专用，带 LV 徽章）──
    const xpFillColor = Number(PALETTE.xp.replace("#", "0x"));
    const makeLocalXpBar = (
      panelX: number, lvOrigin: number, lvAlign: number,
    ) => {
      const g = s.add.container(panelX, 70).setDepth(HUD_DEPTH).setVisible(false);
      const bg = s.add.rectangle(16, 0, 272, 6, 0x0a0e1e, 0.9)
        .setOrigin(0, 0.5).setStrokeStyle(1, 0x3a4a7a);
      const fill = s.add.rectangle(18, 0, 0, 4, xpFillColor)
        .setOrigin(0, 0.5);
      const lv = s.add.text(lvOrigin - panelX, 0, "LV 1",
        pixelTextStyle(8, PALETTE.xp)).setOrigin(lvAlign, 0.5);
      g.add([bg, fill, lv]);
      g.setData("p2hud", true);
      return { group: g, fill, lv };
    };
    // P1：血条面板下方，LV 徽章在条右端外
    const p1Xp = makeLocalXpBar(16, 306, 0);
    this.p1XpGroup = p1Xp.group;
    this.p1XpFill = p1Xp.fill;
    this.p1LvBadge = p1Xp.lv;
    // P2：镜像血条面板下方，LV 徽章在条左端外
    const p2Xp = makeLocalXpBar(GAME_WIDTH - 16 - 284, GAME_WIDTH - 16 - 284 - 8, 1);
    this.p2XpGroup = p2Xp.group;
    this.p2XpFill = p2Xp.fill;
    this.p2LvBadge = p2Xp.lv;

    // ── P2 武器/被动图标栏：右半屏底部（p2hud 标记；分屏时切换 cam2 空间坐标）──
    this.slotBarP2 = s.add.container(0, 0).setDepth(HUD_DEPTH).setVisible(false);
    this.slotBarP2.setData("p2hud", true);

    // ── 底部：经验条 + 等级徽章（单人专用；双人隐藏，改用上面的局部条）──
    this.xpBarParts.push(
      s.add.rectangle(0, GAME_HEIGHT - XP_BAR_H, GAME_WIDTH, XP_BAR_H, 0x0a0e1e, 0.96)
        .setOrigin(0, 0).setDepth(HUD_DEPTH),
      s.add.rectangle(0, GAME_HEIGHT - XP_BAR_H, GAME_WIDTH, 1, 0x6a5cff, 0.5)
        .setOrigin(0, 0).setDepth(HUD_DEPTH + 1),
    );
    this.xpFill = s.add.rectangle(52, GAME_HEIGHT - XP_BAR_H + 2, 0, XP_BAR_H - 4,
      xpFillColor).setOrigin(0, 0).setDepth(HUD_DEPTH + 1);
    this.xpGlow = s.add.image(640, GAME_HEIGHT - XP_BAR_H / 2, "soft_glow")
      .setScale(6, 0.7).setTint(0x46e6a0).setAlpha(0)
      .setBlendMode(Phaser.BlendModes.ADD).setDepth(HUD_DEPTH);
    this.xpBarParts.push(this.xpFill, this.xpGlow);
    this.xpBarParts.push(
      s.add.rectangle(4, GAME_HEIGHT - XP_BAR_H + 2, 44, XP_BAR_H - 4, 0x1a2342, 1)
        .setOrigin(0, 0).setDepth(HUD_DEPTH + 1),
    );
    this.levelText = s.add.text(26, GAME_HEIGHT - XP_BAR_H / 2, "LV 1",
      pixelTextStyle(8, PALETTE.xp)).setOrigin(0.5).setDepth(HUD_DEPTH + 2);
    this.xpBarParts.push(this.levelText);

    // 连杀计数：经验条上方居中，杀戮节奏越快字号颜色越凶
    this.comboText = s.add.text(GAME_WIDTH / 2, GAME_HEIGHT - XP_BAR_H - 32, "",
      pixelTextStyle(12, PALETTE.gold))
      .setOrigin(0.5).setDepth(HUD_DEPTH + 2).setVisible(false);

    // ── 武器/被动图标栏 ──
    this.slotBar = s.add.container(0, 0).setDepth(HUD_DEPTH);

    // ── 低血量危险暗角（默认隐藏，updateDanger 控制）；
    // P2 副本带 p2hud 标记，分屏时 cam2 也要能看到自己的低血预警 ──
    this.dangerVignette = s.add
      .image(0, 0, "danger_vignette")
      .setOrigin(0, 0)
      .setDisplaySize(GAME_WIDTH, GAME_HEIGHT)
      .setDepth(44)
      .setScrollFactor(0)
      .setVisible(false);
    this.dangerVignette2 = s.add
      .image(0, 0, "danger_vignette")
      .setOrigin(0, 0)
      .setDisplaySize(GAME_WIDTH, GAME_HEIGHT)
      .setDepth(44)
      .setScrollFactor(0)
      .setVisible(false);
    this.dangerVignette2.setData("p2hud", true);

    // ── Boss 血条（默认隐藏）──
    this.buildBossBar();

    // 相机跟随玩家后，depth>=44 的全部是屏幕固定 HUD，统一取消滚动因子。
    // 世界空间的伤害飘字 depth=40、敌人血条 15、阴影层 4 必须保持跟随，阈值不能下压。
    s.children.list
      .filter((o) => (o as unknown as { depth: number }).depth >= 44)
      .forEach((o) =>
        (o as unknown as Phaser.GameObjects.Components.ScrollFactor).setScrollFactor(0),
      );
  }

  private buildBossBar(): void {
    const s = this.scene;
    this.bossBar = s.add.container(0, 0).setDepth(HUD_DEPTH + 5).setVisible(false);
    const w = 540;
    const x = GAME_WIDTH / 2;
    this.bossName = s.add.text(x, 70, "", textStyle(17, "#ff9fb8")).setOrigin(0.5);
    const bg = s.add.rectangle(x, 92, w, 18, 0x1e0a14, 0.95)
      .setStrokeStyle(2, 0xff5a8a);
    this.bossFill = s.add.rectangle(x - w / 2 + 3, 92, w - 6, 13, 0xff4d6d)
      .setOrigin(0, 0.5);
    const shine = s.add.rectangle(x - w / 2 + 3, 88, w - 6, 3, 0xffffff, 0.25)
      .setOrigin(0, 0.5);
    this.bossBar.add([this.bossName, bg, this.bossFill, shine]);
  }

  /**
   * 连杀计数展示：由 GameScene 在每次击杀 / 连杀超时归零时调用。
   * count 低于门槛不显示；跨档位时由 GameScene 单独弹称号。
   */
  setCombo(count: number, color: string): void {
    if (count < COMBO_SHOW_MIN) {
      this.comboText.setVisible(false);
      this.comboShown = 0;
      return;
    }
    if (count === this.comboShown) return;
    this.comboShown = count;
    this.comboText
      .setText(`×${count} 连 杀`)
      .setColor(color)
      .setVisible(true)
      .setAlpha(1)
      .setScale(1.3);
    this.scene.tweens.add({
      targets: this.comboText,
      scale: 1,
      duration: 170,
      ease: "Back.easeOut",
    });
  }

  /**
   * 双人模式开关：切换经验条显示形态——双人用两条局部条（跟在血条后面，
   * 各自独立），单人保留底部全宽条的原节奏。在场景创建时调用一次。
   */
  setCoopMode(on: boolean): void {
    this.coopMode = on;
    this.xpBarParts.forEach((o) => o.setVisible(!on));
    this.p1XpGroup.setVisible(on);
    if (on) {
      // 经验泛光挂在底部条上，双人改为局部条后不再使用
      this.xpGlow?.setAlpha(0);
    }
  }

  /**
   * 分屏布局切换：P1 专属区（血条/小地图/芯片）固定左半屏不动；
   * 仅计时器收纳进左半屏、P2 专属 HUD 切换 cam2 视口内坐标。
   * scrollFactor=0 的对象坐标以"各相机视口左上角"为原点：分屏时 cam2
   * 视口起点在屏幕 x=640，P2 HUD 必须换成 cam2 视口内坐标（否则画到屏幕外），
   * 并让主相机忽略它们避免在左半屏重复渲染；合并时切回全屏坐标并撤销忽略。
   */
  setSplitLayout(on: boolean): void {
    if (this.splitLayout === on) return;
    this.splitLayout = on;
    // 计时器：分屏时收纳为小号数字放左半屏；合并时归位顶部中央
    this.timerPanel.setVisible(!on);
    this.progressBg.setVisible(!on);
    this.progressFill.setVisible(!on);
    this.timerText.x = on ? 358 : GAME_WIDTH / 2;
    this.timerText.setFontSize(on ? 14 : 18);
    this.comboText.x = on ? GAME_WIDTH / 4 : GAME_WIDTH / 2;
    // P2 专属 HUD：屏幕目标位置固定，仅坐标系切换
    const main = this.scene.cameras.main;
    const p2HudObjects: Phaser.GameObjects.GameObject[] = [
      this.p2Panel, this.p2MapPanel, this.p2MapGfx, this.p2XpGroup, this.slotBarP2,
    ];
    if (on) {
      this.p2Panel.setPosition(GAME_WIDTH - 16 - 284 - GAME_WIDTH / 2, 14);
      this.p2MapPanel.setPosition(GAME_WIDTH - 16 - (MM_W + 12) - GAME_WIDTH / 2, 74);
      // P2 局部经验条与血条面板同宽镜像（cx 不动，仅 x 平移半屏）
      this.p2XpGroup.setPosition(GAME_WIDTH - 16 - 284 - GAME_WIDTH / 2, 70);
      this.slotBarP2.x = -GAME_WIDTH / 2;
      main.ignore(p2HudObjects);
    } else {
      this.p2Panel.setPosition(GAME_WIDTH - 16 - 284, 14);
      this.p2MapPanel.setPosition(GAME_WIDTH - 16 - (MM_W + 12), 74);
      this.p2XpGroup.setPosition(GAME_WIDTH - 16 - 284, 70);
      this.slotBarP2.x = 0;
      const camId = main.id;
      p2HudObjects.forEach((o) => {
        (o as unknown as { cameraFilter: number }).cameraFilter &= ~camId;
      });
    }
    // P2 小地图：仅分屏时显示；帧内容由 updateMinimap 驱动
    this.p2MapPanel.setVisible(on);
    if (!on) this.p2MapGfx.setVisible(false);
  }

  /** Boss 降临横幅：红黑面板滑入停留后自动退出 */
  showBossBanner(name: string): void {
    const s = this.scene;
    const c = s.add.container(GAME_WIDTH / 2, 150).setDepth(90).setScrollFactor(0);
    const panel = s.add.image(0, 0, "banner");
    const label = s.add.text(0, 0, `⚠ ${name} 降临`,
      textStyle(24, "#ff8fb0")).setOrigin(0.5);
    c.add([panel, label]);
    c.setAlpha(0);
    s.tweens.add({
      targets: c,
      alpha: 1,
      y: 130,
      duration: 260,
      ease: "Back.easeOut",
      onComplete: () => {
        s.time.delayedCall(1600, () => {
          s.tweens.add({
            targets: c,
            alpha: 0,
            y: 110,
            duration: 300,
            onComplete: () => c.destroy(),
          });
        });
      },
    });
  }

  updateHud(s: HudSnapshot): void {
    const hpRatio = Math.max(0, s.hp / s.maxHp);
    this.hpFill.width = Math.max(0, 268 * hpRatio);
    // 回血时残影立即追上主条；掉血时残影留在原地慢慢回缩
    if (268 * hpRatio > this.hpGhost.width) this.hpGhost.width = 268 * hpRatio;
    this.hpGhostTarget = 268 * hpRatio;
    this.hpText.setText(`${Math.ceil(s.hp)}/${s.maxHp}`);
    const xpRatio = Math.min(1, s.xp / s.xpNext);
    this.xpFill.width = Math.max(0, (GAME_WIDTH - 60) * xpRatio);
    this.levelText.setText(`LV ${s.level}`);
    // 升级进度增长时，经验条泛光一闪
    if (s.xp !== this.lastXp) {
      this.lastXp = s.xp;
      this.xpGlow.setAlpha(0.35);
      this.scene.tweens.add({
        targets: this.xpGlow,
        alpha: 0,
        duration: 420,
      });
    }
    const m = Math.floor(s.elapsedSec / 60);
    const sec = Math.floor(s.elapsedSec % 60);
    this.timerText.setText(
      `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`,
    );
    this.progressFill.width =
      160 * Math.min(1, s.elapsedSec / RUN_DURATION_SEC);
    this.goldText.setText(`${s.gold}`);
    if (s.gold !== this.lastGold) {
      this.lastGold = s.gold;
      this.goldIcon.setScale(0.85);
      this.scene.tweens.add({
        targets: this.goldIcon,
        scale: 1.3,
        duration: 180,
        yoyo: true,
        ease: "Back.easeOut",
      });
    }
    this.killsText.setText(`击杀 ${s.kills}`);
    // P2 生命面板：与 P1 同款更新节奏（数字 + 主条 + 残影），倒下/单人自动隐藏
    if (s.p2) {
      this.p2Panel.setVisible(true);
      const p2Ratio = Math.max(0, s.p2.hp / s.p2.maxHp);
      this.p2HpFill.width = Math.max(0, 268 * p2Ratio);
      if (268 * p2Ratio > this.p2HpGhost.width) {
        this.p2HpGhost.width = 268 * p2Ratio;
      }
      this.p2GhostTarget = 268 * p2Ratio;
      this.p2HpText.setText(`${Math.ceil(s.p2.hp)}/${s.p2.maxHp}`);
    } else {
      this.p2Panel.setVisible(false);
    }
    // 局部经验条：双人时各自跟在血条面板正下方（经验/等级按玩家独立）
    if (this.coopMode) {
      this.p1XpFill.width = Math.max(0, 268 * Math.min(1, s.xp / s.xpNext));
      this.p1LvBadge.setText(`LV ${s.level}`);
    }
    if (s.p2) {
      this.p2XpGroup.setVisible(true);
      this.slotBarP2.setVisible(true);
      this.p2XpFill.width = Math.max(0, 268 * Math.min(1, s.p2.xp / s.p2.xpNext));
      this.p2LvBadge.setText(`LV ${s.p2.level}`);
    } else {
      this.p2XpGroup.setVisible(false);
      this.slotBarP2.setVisible(false);
    }
    this.renderSlots(s);
    this.renderBoss(s);
    this.updateDanger(s);
  }

  /** 低血量（<30%）红色边缘脉冲预警，降低莫名暴毙的挫败；双人时任一存活玩家低血即触发 */
  private updateDanger(s: HudSnapshot): void {
    const lowHp = (s.hp / s.maxHp < 0.3 && s.hp > 0) ||
      (!!s.p2 && s.p2.hp > 0 && s.p2.hp / s.p2.maxHp < 0.3);
    this.dangerVignette.setVisible(lowHp);
    this.dangerVignette2.setVisible(lowHp);
    const tw = this.scene.tweens.getTweensOf(this.dangerVignette);
    if (lowHp && tw.length === 0) {
      this.scene.tweens.add({
        targets: [this.dangerVignette, this.dangerVignette2],
        alpha: 0.55,
        duration: 480,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
      });
    } else if (!lowHp && tw.length > 0) {
      tw.forEach((t) => t.stop());
      this.dangerVignette.setAlpha(1);
      this.dangerVignette2.setAlpha(1);
    }
  }

  private renderSlots(s: HudSnapshot): void {
    // P1 栏：武器左起、被动右对齐（单人/双人通用，左半屏）
    this.renderSlotsInto(this.slotBar, s.weapons, s.passives, 0, false);
    // P2 栏：右半屏镜像，武器左起、被动紧随其后单排（半屏内放得下）
    if (s.p2) {
      this.renderSlotsInto(
        this.slotBarP2, s.p2.weapons, s.p2.passives, GAME_WIDTH / 2, true,
      );
    }
  }

  private renderSlotsInto(
    bar: Phaser.GameObjects.Container,
    weapons: { id: string; level: number; maxed: boolean }[],
    passives: { id: string; level: number }[],
    offsetX: number,
    passivesInline: boolean,
  ): void {
    bar.removeAll(true);
    const drawSlot = (
      id: string,
      level: number,
      maxed: boolean,
      x: number,
      isPassive: boolean,
    ) => {
      const c = this.scene.add.container(x, GAME_HEIGHT - XP_BAR_H - SLOT / 2 - 10);
      const plate = this.scene.add.image(0, 0, "hud_slot");
      if (maxed) plate.setTint(0x9a8a5a);
      // 面板纹理自带描边，不再叠 rim，避免双层边框
      const tex = this.scene.textures.exists(iconFor(id)) ? iconFor(id) : "particle";
      const icon = this.scene.add.image(0, -3, tex).setScale(1.05);
      c.add([plate, icon]);
      // 等级小点：进化武器按成长级（E1→E5）显示
      const dots = EVOLUTIONS[id]
        ? EVO_MAX_LEVEL
        : isPassive ? PASSIVES[id]?.maxLevel ?? 5 : WEAPONS[id]?.maxLevel ?? 8;
      for (let i = 0; i < dots; i++) {
        const dot = this.scene.add.rectangle(
          -((dots - 1) * 4.5) / 2 + i * 4.5,
          SLOT / 2 - 8,
          3,
          3,
          i < level ? (maxed ? RARITY.legend.color : 0x9d8cff) : 0x33405f,
        );
        c.add(dot);
      }
      bar.add(c);
    };
    weapons.forEach((w, i) => {
      drawSlot(w.id, w.level, w.maxed, offsetX + 34 + i * (SLOT + 8), false);
    });
    if (passivesInline) {
      // P2 栏：被动紧随武器之后单排（右半屏宽度内放下）
      const nW = weapons.length;
      passives.forEach((p, i) => {
        drawSlot(p.id, p.level, p.level >= 5,
          offsetX + 34 + (nW + i) * (SLOT + 8) + 10, true);
      });
    } else {
      passives.forEach((p, i) => {
        drawSlot(p.id, p.level, p.level >= 5,
          offsetX + GAME_WIDTH - 34 - i * (SLOT + 8), true);
      });
    }
  }

  private renderBoss(s: HudSnapshot): void {
    if (!s.bossHp) {
      this.bossBar.setVisible(false);
      return;
    }
    this.bossBar.setVisible(true);
    this.bossName.setText(s.bossHp.name);
    this.bossFill.width = Math.max(0, 534 * s.bossHp.ratio);
  }

  showLevelUp(
    choices: UpgradeChoice[],
    onPick: (c: UpgradeChoice) => void,
    who: "p1" | "p2" = "p1",
    local = false,
    autoMs = 0,
  ): void {
    const s = this.scene;
    const isP2 = who === "p2";
    const container = s.add.container(0, 0).setDepth(100);
    // 双人局部卡：P2 走专属容器（p2hud 标记豁免 cam2 忽略，对齐归属相机）；
    // P1 与单人共用主 overlay（cam1 对齐，cam1 视口起点恒为 0，无需 shift）
    if (local && isP2) {
      container.setData("p2hud", true);
      this.p2Overlay = container;
    } else {
      this.overlay = container;
    }
    // 暗罩：单人全屏重遮罩；双人局部只轻微聚焦，战斗不中断
    container.add(s.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x05070f,
      local ? 0.14 : 0.78).setOrigin(0, 0));
    // 局部卡子坐标以"分屏 cam2 空间"表达：半屏中心恒为 320（P2 卡靠
    // UPDATE 钩子的 shift 在合并态补 640，屏幕位置仍是右半屏中心 960）
    const cx = local ? GAME_WIDTH / 4 : GAME_WIDTH / 2;
    const cy = local ? 430 : GAME_HEIGHT / 2;
    const scale = local ? 0.62 : 1;

    if (local) {
      container.add(s.add.text(cx, 286, `等 级 提 升 · ${who.toUpperCase()}`,
        textStyle(20, PALETTE.gold, { fontStyle: "bold" })).setOrigin(0.5));
      container.add(s.add.text(cx, 312, "选择一项强化（战斗继续）",
        textStyle(13, PALETTE.textDim)).setOrigin(0.5));
    } else {
      // 标题装饰线
      const lineL = s.add.rectangle(GAME_WIDTH / 2 - 200, 130, 150, 2, 0x6a5cff, 0.6)
        .setOrigin(1, 0.5);
      const lineR = s.add.rectangle(GAME_WIDTH / 2 + 200, 130, 150, 2, 0x6a5cff, 0.6)
        .setOrigin(0, 0.5);
      container.add([lineL, lineR]);
      // 双人：标题标注归属玩家，避免搞不清是谁的升级
      const ownerTag = who === "p2" ? " · P2" : "";
      container.add(s.add.text(GAME_WIDTH / 2, 118, `等 级 提 升${ownerTag}`,
        textStyle(36, PALETTE.gold, { fontStyle: "bold" })).setOrigin(0.5));
      container.add(s.add.text(GAME_WIDTH / 2, 158, "选择一项强化",
        textStyle(16, PALETTE.textDim)).setOrigin(0.5));
    }

    const cardW = UI.cardW;
    const cardH = UI.cardH;
    const gap = 26;
    const step = (cardW + gap) * scale;
    choices.forEach((choice, i) => {
      const x = cx + (i - (choices.length - 1) / 2) * step;
      // P2 局部卡的快捷键是 4/5/6（1/2/3 留给 P1，两卡可同时在场）
      const keyLabel = local && isP2 ? String(i + 4) : undefined;
      this.buildCard(container, choice, x, cy, cardW, cardH, i,
        () => pick(choice), scale, keyLabel);
    });

    // 局部卡倒计时：到点由 GameScene 自动随机选卡，期间战斗照常进行
    if (local && autoMs > 0) {
      const barY = 566;
      container.add(s.add.rectangle(cx - 140, barY, 280, 6, 0x0a0e1e, 0.9)
        .setOrigin(0, 0.5).setStrokeStyle(1, 0x3a4a7a));
      const fill = s.add.rectangle(cx - 138, barY, 276, 4, 0x9d8cff)
        .setOrigin(0, 0.5);
      container.add(fill);
      s.tweens.add({ targets: fill, width: 0, duration: autoMs, ease: "Linear" });
      container.add(s.add.text(cx, barY + 16,
        `${Math.round(autoMs / 1000)} 秒后自动选择（${isP2 ? "按 4/5/6" : "按 1/2/3"}）`,
        textStyle(12, PALETTE.textDim)).setOrigin(0.5));
    }

    const pick = (c: UpgradeChoice) => {
      if (!this.overlay && !this.p2Overlay) return;
      this.closePanel();
      onPick(c);
    };

    const keyMap: Record<string, number> = local && isP2
      ? { Digit4: 0, Digit5: 1, Digit6: 2, Numpad4: 0, Numpad5: 1, Numpad6: 2 }
      : { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 };
    const handler = (e: KeyboardEvent) => {
      const idx = keyMap[e.code];
      if (idx !== undefined && choices[idx]) pick(choices[idx]);
    };
    if (local && isP2) this.p2KeyHandler = handler;
    else this.keyHandler = handler;
    s.input.keyboard!.on("keydown", handler);
  }

  private buildCard(
    container: Phaser.GameObjects.Container,
    choice: UpgradeChoice,
    x: number,
    y: number,
    w: number,
    h: number,
    index: number,
    onClick: () => void,
    scale = 1,
    keyLabel?: string,
  ): void {
    const s = this.scene;
    const rarityHex = "#" + choice.color.toString(16).padStart(6, "0");
    const group = s.add.container(x, y).setScale(scale);

    // 卡片主体（纹理面板 + 稀有度描边 + 辉光）
    const glow = s.add.image(0, 0, "soft_glow")
      .setScale((w / 128) * 1.6, (h / 128) * 1.5)
      .setTint(choice.color)
      .setAlpha(choice.kind === "evolve" ? 0.4 : 0.2)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(0);
    const card = s.add.image(0, 0, "upgrade_card").setDepth(1);
    const rim = s.add.rectangle(0, 0, w - 6, h - 6)
      .setStrokeStyle(3, choice.color).setDepth(2);
    // 顶部稀有度色带 + 稀有度·类型标签（颜色即价值：稀有→史诗→传说→进化）
    const band = s.add.rectangle(0, -h / 2 + 24, w - 12, 34, choice.color, 0.16)
      .setDepth(2);
    const rarityDef =
      choice.rarity && choice.rarity in RARITY
        ? RARITY[choice.rarity as keyof typeof RARITY]
        : null;
    const tag = s.add.text(0, -h / 2 + 24,
      choice.kind === "evolve" ? "★ 进 化 ★" :
      rarityDef ? `${rarityDef.name} · ${choice.kind === "passive" ? "被动" : "武器"}` :
      choice.kind === "passive" ? "被 动" : "武 器",
      textStyle(15, rarityHex)).setOrigin(0.5).setDepth(3);
    // 图标徽章（圆形底 + 图标）
    const medallion = s.add.circle(0, -58, 34, 0x10162c, 0.95)
      .setStrokeStyle(2.5, choice.color).setDepth(3);
    const medallionGlow = s.add.image(0, -58, "soft_glow")
      .setScale(0.85).setTint(choice.color).setAlpha(0.5)
      .setBlendMode(Phaser.BlendModes.ADD).setDepth(2);
    const iconTex = this.scene.textures.exists(iconFor(choice.id.replace(/^(w|new|p|newp|evo)_/, "")))
      ? iconFor(choice.id.replace(/^(w|new|p|newp|evo)_/, ""))
      : "particle";
    const icon = s.add.image(0, -58, iconTex).setScale(1.9).setDepth(4);
    const name = s.add.text(0, -6, choice.name,
      textStyle(21, PALETTE.text)).setOrigin(0.5).setDepth(3);
    // 等级进度点（进化卡不显示）
    if (choice.level && choice.kind !== "evolve") {
      const lvText = s.add.text(0, 22, `Lv ${choice.level}`,
        pixelTextStyle(9, rarityHex)).setOrigin(0.5).setDepth(3);
      group.add(lvText);
    }
    const desc = s.add.text(0, 58, choice.desc,
      textStyle(15, PALETTE.textDim, {
        align: "center",
        // 中文没有空格断行点，必须开启高级换行，否则长句会溢出卡片
        wordWrap: { width: w - 44, useAdvancedWrap: true },
      }))
      .setOrigin(0.5, 0).setDepth(3);
    // 快捷键徽章（双人局部卡：P2 用 4/5/6，与 P1 的 1/2/3 并存）
    const keyBadge = s.add.circle(0, h / 2 - 26, 13, 0x1a2342, 0.95)
      .setStrokeStyle(1.5, 0x5a6ac4).setDepth(3);
    const keyText = s.add.text(0, h / 2 - 26, keyLabel ?? String(index + 1),
      pixelTextStyle(9, PALETTE.textDim)).setOrigin(0.5).setDepth(4);

    group.add([glow, card, rim, band, tag, medallionGlow, medallion, icon, name, desc, keyBadge, keyText]);
    container.add(group);

    // 命中区：用隐形矩形覆盖整卡（跟随卡片缩放）
    const hit = s.add.rectangle(x, y, w * scale, h * scale, 0x000000, 0)
      .setInteractive({ useHandCursor: true });
    hit.on("pointerover", () => {
      s.tweens.add({ targets: group, scale: scale * 1.045, duration: 130, ease: "Back.easeOut" });
      s.tweens.add({ targets: glow, alpha: 0.5, duration: 130 });
    });
    hit.on("pointerout", () => {
      s.tweens.add({ targets: group, scale: scale, duration: 130 });
      s.tweens.add({ targets: glow, alpha: choice.kind === "evolve" ? 0.4 : 0.2, duration: 130 });
    });
    hit.on("pointerdown", () => {
      s.tweens.add({
        targets: group, scale: 0.95, duration: 80, yoyo: true,
        onComplete: onClick,
      });
    });
    container.add(hit);

    // 入场动画：依次浮起
    group.setAlpha(0);
    group.y += 26;
    s.tweens.add({
      targets: group,
      alpha: 1,
      y: y,
      duration: 260,
      delay: 60 + index * 80,
      ease: "Back.easeOut",
    });
  }

  showPause(
    onResume: () => void,
    onMenu: () => void,
    onToggleMute: () => boolean,
  ): void {
    const container = this.scene.add.container(0, 0).setDepth(120);
    container.add(this.scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x05070f, 0.82)
      .setOrigin(0, 0));
    const cy = GAME_HEIGHT / 2;
    const cx = GAME_WIDTH / 2;
    const panel = this.scene.add.image(cx, cy, "modal_panel");
    const lineL = this.scene.add.rectangle(cx - 130, cy - 132, 90, 2, 0x6a5cff, 0.6)
      .setOrigin(1, 0.5);
    const lineR = this.scene.add.rectangle(cx + 130, cy - 132, 90, 2, 0x6a5cff, 0.6)
      .setOrigin(0, 0.5);
    const title = this.scene.add.text(cx, cy - 148, "已 暂 停",
      textStyle(34, PALETTE.arcaneLight, { fontStyle: "bold" })).setOrigin(0.5);
    container.add([panel, lineL, lineR, title]);

    // 主次分层：继续 = 主 CTA，其余为次级按钮
    const cta = this.scene.add.rectangle(cx, cy - 78, 260, 52, 0x4a5ccf)
      .setStrokeStyle(2, 0x9d8cff);
    const ctaText = this.scene.add.text(cx, cy - 78, "继 续",
      textStyle(19, "#ffffff", { fontStyle: "bold" })).setOrigin(0.5);
    cta.setInteractive({ useHandCursor: true });
    cta.on("pointerover", () => cta.setFillStyle(0x5a6ce0));
    cta.on("pointerout", () => cta.setFillStyle(0x4a5ccf));
    cta.on("pointerdown", () => {
      container.destroy();
      this.overlay = null;
      onResume();
    });
    container.add([cta, ctaText]);

    const mk = (label: string, dy: number, cb: () => void) => {
      const btn = this.scene.add.rectangle(cx, cy + dy, 260, 44, 0x1d2748)
        .setStrokeStyle(1.5, 0x35436f);
      const t = this.scene.add.text(cx, cy + dy, label,
        textStyle(16, PALETTE.textDim)).setOrigin(0.5);
      btn.setInteractive({ useHandCursor: true });
      btn.on("pointerover", () => {
        btn.setFillStyle(0x27335c);
        btn.setStrokeStyle(1.5, 0x4a5ac0);
        t.setColor(PALETTE.text);
      });
      btn.on("pointerout", () => {
        btn.setFillStyle(0x1d2748);
        btn.setStrokeStyle(1.5, 0x35436f);
        t.setColor(PALETTE.textDim);
      });
      btn.on("pointerdown", () => cb());
      container.add([btn, t]);
    };
    mk("切 换 全 屏", -14, () => {
      toggleFullscreen(this.scene);
    });
    mk("静音 / 取消静音", 44, () => {
      onToggleMute();
    });
    mk("返回主菜单", 102, () => onMenu());
    // 键位提示：键帽样式
    container.add([
      this.keycap("ESC", cx - 72, cy + 152),
      this.scene.add.text(cx - 34, cy + 152, "继续",
        textStyle(13, PALETTE.textFaint)).setOrigin(0, 0.5),
      this.keycap("F", cx + 52, cy + 152),
      this.scene.add.text(cx + 90, cy + 152, "全屏",
        textStyle(13, PALETTE.textFaint)).setOrigin(0, 0.5),
    ]);
    // 入场演出
    container.setAlpha(0);
    this.scene.tweens.add({
      targets: container,
      alpha: 1,
      duration: 220,
      ease: "Cubic.easeOut",
    });
    this.overlay = container;
  }

  /** 键帽装饰：像素提示的按键框 */
  private keycap(label: string, x: number, y: number): Phaser.GameObjects.Container {
    const c = this.scene.add.container(x, y);
    const bg = this.scene.add.rectangle(0, 0, 44, 24, 0x1a2342, 0.95)
      .setStrokeStyle(1.5, 0x5a6ac4);
    const t = this.scene.add.text(0, 0, label,
      pixelTextStyle(8, PALETTE.textDim)).setOrigin(0.5);
    c.add([bg, t]);
    return c;
  }

  showResult(
    stats: {
      victory: boolean;
      time: number;
      level: number;
      kills: number;
      gold: number;
      gems: number;
      maxCrit: number;
      evolutions: number;
      hitsTaken: number;
      difficulty: string;
      rating: "S" | "A" | "B" | "C" | "D";
      /** 双人：双方各自等级；单人/null 时"达成等级"只显示 P1 */
      coop?: { p1Level: number; p2Level: number } | null;
    },
    onMenu: () => void,
  ): void {
    const s = this.scene;
    const container = s.add.container(0, 0).setDepth(110);
    container.add(s.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT,
      stats.victory ? 0x0a1a14 : 0x160810, 0.86).setOrigin(0, 0));
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;
    container.add(s.add.image(cx, cy, "result_panel"));
    const title = s.add.text(cx, cy - 222,
      stats.victory ? "✦ 裂隙已封印 ✦" : "阵 亡",
      textStyle(40, stats.victory ? PALETTE.gold : "#ff6b66", { fontStyle: "bold" }))
      .setOrigin(0.5);
    container.add(title);

    // 局内表现评级：系统字体粗体（像素字体子集缺字母字形会渲染残缺）
    const ratingColor: Record<string, string> = {
      S: PALETTE.gold,
      A: "#c99bff",
      B: "#7fd8ff",
      C: "#7dffc4",
      D: PALETTE.textDim,
    };
    container.add(s.add.text(cx - 90, cy - 158, "战 绩 评 级",
      textStyle(14, PALETTE.textFaint)).setOrigin(0.5));
    const ratingBadge = s.add.container(cx - 90, cy - 122);
    const ratingDisc = s.add.circle(0, 0, 36, 0x10162c, 0.95)
      .setStrokeStyle(2.5, Phaser.Display.Color.HexStringToColor(ratingColor[stats.rating]).color);
    // 评级用中文词：像素字体子集缺拉丁字形，中文渲染最稳
    const ratingCN: Record<string, string> = {
      S: "传说", A: "史诗", B: "优秀", C: "良好", D: "再战",
    };
    const ratingText = s.add.text(0, 0, ratingCN[stats.rating] ?? stats.rating,
      textStyle(20, ratingColor[stats.rating], { fontStyle: "bold" })).setOrigin(0.5);
    ratingBadge.add([ratingDisc, ratingText]);
    container.add(ratingBadge);
    // 关键战果摘要（评级右侧）：胜利显示封印成功，失败显示阵亡时间避免与下表重复
    const m = Math.floor(stats.time / 60);
    const sec = Math.floor(stats.time % 60);
    const summary = s.add.text(cx + 60, cy - 158,
      stats.victory ? "封印成功" : "阵亡于",
      textStyle(14, PALETTE.textFaint)).setOrigin(0.5);
    const summaryVal = s.add.text(cx + 60, cy - 128,
      `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`,
      pixelTextStyle(15, PALETTE.text)).setOrigin(0.5);
    container.add([summary, summaryVal]);

    // 八维数据：两列。列宽 264×2 + 间距 20 = 548，
    // 面板 620 宽内左右各留 36px 边距（366..630 / 650..914），绝不溢出。
    const rows: [string, string][] = [
      [
        "达成等级",
        stats.coop
          ? `P1 LV ${stats.coop.p1Level} · P2 LV ${stats.coop.p2Level}`
          : `LV ${stats.level}`,
      ],
      ["总击杀", String(stats.kills)],
      ["拾取宝石", String(stats.gems)],
      ["最高暴击", String(stats.maxCrit)],
      ["进化武器", `${stats.evolutions} 件`],
      ["受击次数", String(stats.hitsTaken)],
      ["游戏难度", difficultyOf(stats.difficulty).name],
      ["获得金币", `${stats.gold}`],
    ];
    rows.forEach(([k, v], i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 380 + col * 284;
      const yy = cy - 60 + row * 52;
      container.add(s.add.rectangle(x - 14, yy, 264, 40, 0x10162c, 0.85)
        .setOrigin(0, 0).setStrokeStyle(1, 0x2a3a6a));
      container.add(s.add.text(x + 4, yy + 20, k,
        textStyle(15, PALETTE.textDim)).setOrigin(0, 0.5));
      container.add(s.add.text(x + 240, yy + 20, v,
        textStyle(16, PALETTE.text)).setOrigin(1, 0.5));
    });

    const btn = s.add.rectangle(cx, cy + 214, 260, 52, 0x4a5ccf)
      .setStrokeStyle(2, 0x9d8cff);
    const btnText = s.add.text(cx, cy + 214, "返 回 主 菜 单",
      textStyle(19, "#ffffff", { fontStyle: "bold" })).setOrigin(0.5);
    btn.setInteractive({ useHandCursor: true });
    btn.on("pointerover", () => btn.setFillStyle(0x5a6ce0));
    btn.on("pointerout", () => btn.setFillStyle(0x4a5ccf));
    btn.on("pointerdown", () => onMenu());
    container.add([btn, btnText]);
    s.input.keyboard!.once("keydown-ESC", () => onMenu());
    // 入场演出：面板缩放浮现
    container.setAlpha(0);
    container.setScale(0.94);
    s.tweens.add({
      targets: container,
      alpha: 1,
      scale: 1,
      duration: 360,
      ease: "Back.easeOut",
    });
    this.overlay = container;
  }

  /** 按 120ms 节奏重绘小地图：P1 一份固定在左半屏；分屏时 P2 的那份渲染在右半屏（各画自己的视野框） */
  updateMinimap(p1: MinimapData, p2?: MinimapData): void {
    // 内容绘制原点 = 各自面板位置 + (6,22)；P2 在分屏时用 cam2 视口空间坐标
    this.drawMinimap(this.minimapGfx, p1, 16 + 6, 74 + 22);
    if (p2 && this.splitLayout) {
      this.drawMinimap(
        this.p2MapGfx, p2,
        GAME_WIDTH - 16 - (MM_W + 12) - GAME_WIDTH / 2 + 6,
        74 + 22,
      );
      this.p2MapGfx.setVisible(true);
    } else {
      this.p2MapGfx.setVisible(false);
    }
  }

  /** 单份小地图绘制：四群系色块 + 道具点 + 视野框 + Boss/双玩家点 */
  private drawMinimap(
    g: Phaser.GameObjects.Graphics,
    data: MinimapData,
    mmX: number,
    mmY: number,
  ): void {
    const pad = 8;
    const sx = (MM_W - pad * 2) / data.world.w;
    const sy = (MM_H - pad * 2) / data.world.h;
    const px = (wx: number) => mmX + pad + wx * sx;
    const py = (wy: number) => mmY + pad + wy * sy;
    g.clear();
    // 四群系色块
    const hw = (data.world.w / 2) * sx;
    const hh = (data.world.h / 2) * sy;
    const zoneRects: [number, number, number][] = [
      [px(0), py(0), ZONES[0].mm],
      [px(data.world.w / 2), py(0), ZONES[1].mm],
      [px(0), py(data.world.h / 2), ZONES[2].mm],
      [px(data.world.w / 2), py(data.world.h / 2), ZONES[3].mm],
    ];
    for (const [zx, zy, color] of zoneRects) {
      g.fillStyle(color, 0.55);
      g.fillRect(zx, zy, hw, hh);
    }
    // 道具点：石柱蓝灰 / 水晶紫 / 裂隙红
    for (const p of data.props) {
      const color = p.kind === "rift" ? 0xff5a7a
        : p.kind === "crystal" ? 0xb79bff : 0x8fa0c8;
      g.fillStyle(color, p.kind === "rift" ? 0.95 : 0.7);
      g.fillRect(px(p.x) - 1, py(p.y) - 1, p.kind === "rift" ? 3 : 2, p.kind === "rift" ? 3 : 2);
    }
    // 当前摄像机视野框
    g.lineStyle(1, 0x9fb4ff, 0.55);
    g.strokeRect(
      px(data.cam.x),
      py(data.cam.y),
      data.cam.w * sx,
      data.cam.h * sy,
    );
    // Boss：红色菱形，优先级最高
    if (data.boss) {
      const bx = px(data.boss.x);
      const by = py(data.boss.y);
      g.fillStyle(0xff3b5c, 1);
      g.fillTriangle(bx, by - 4, bx + 4, by, bx, by + 4);
      g.fillTriangle(bx, by - 4, bx - 4, by, bx, by + 4);
    }
    // 双玩家点：P1 金 / P2 青，两份小地图上颜色全局一致（一眼分清谁是谁）
    const selfColor = data.selfColor ?? 0xffd66b;
    const mateColor = selfColor === 0x4de8d8 ? 0xffd66b : 0x4de8d8;
    g.fillStyle(selfColor, 1);
    g.fillCircle(px(data.self.x), py(data.self.y), 2.6);
    g.lineStyle(1, 0xffffff, 0.9);
    g.strokeCircle(px(data.self.x), py(data.self.y), 3.8);
    if (data.mate) {
      g.fillStyle(mateColor, 1);
      g.fillCircle(px(data.mate.x), py(data.mate.y), 2.6);
      g.lineStyle(1, 0xffffff, 0.9);
      g.strokeCircle(px(data.mate.x), py(data.mate.y), 3.8);
    }
  }

  private closePanel(): void {
    this.overlay?.destroy();
    this.overlay = null;
    this.p2Overlay?.destroy();
    this.p2Overlay = null;
    if (this.keyHandler) {
      this.scene.input.keyboard!.off("keydown", this.keyHandler);
      this.keyHandler = undefined;
    }
    if (this.p2KeyHandler) {
      this.scene.input.keyboard!.off("keydown", this.p2KeyHandler);
      this.p2KeyHandler = undefined;
    }
  }

  /** 关闭暂停面板（ESC 恢复路径使用；按钮路径自行销毁容器） */
  closePauseOverlay(): void {
    if (this.overlay || this.p2Overlay) this.closePanel();
  }

  /** 强制关闭全部模态（升级卡/暂停）：结算屏出现前调用，避免双层叠加 */
  closeAllPanels(): void {
    this.closePanel();
  }

  /** DEV 断言用：当前是否存在模态覆盖层（暂停/升级卡/局部卡/结算） */
  hasOverlay(): boolean {
    return this.overlay !== null || this.p2Overlay !== null;
  }
}
