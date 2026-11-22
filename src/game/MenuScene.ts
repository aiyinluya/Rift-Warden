import Phaser from "phaser";
import { GAME_WIDTH, GAME_HEIGHT, META_UPGRADES, metaCost, type MetaUpgradeId, DIFFICULTY, type DifficultyId, CHARACTERS, type CharacterId } from "./config";
import { PALETTE, textStyle, pixelTextStyle, panelTexture } from "./theme";
import { createCharacterTextures } from "./art/PixelArt";
import { createIcons } from "./art/IconFactory";
import { createProjectileTextures } from "./art/ProjectileArt";
import { createWorldTextures } from "./art/WorldArt";
import { loadMeta, saveMeta, defaultMeta } from "./storage";
import { Sfx } from "./Sfx";
import { bindFullscreenKey } from "./Fullscreen";
import type { MetaProgress } from "./types";

/** 商店卡片尺寸 */
const SHOP_CARD_W = 300;
const SHOP_CARD_H = 196;

export class MenuScene extends Phaser.Scene {
  private meta!: MetaProgress;
  private sfx = Sfx.instance;
  private stars: Phaser.GameObjects.Arc[] = [];
  private shopContainer: Phaser.GameObjects.Container | null = null;
  private helpContainer: Phaser.GameObjects.Container | null = null;
  /** 商店卡片可刷新部件的引用表（购买后原地刷新，避免重建卡顿） */
  private shopRefs = new Map<
    MetaUpgradeId,
    {
      card: Phaser.GameObjects.Image;
      pips: Phaser.GameObjects.Rectangle[];
      lvText: Phaser.GameObjects.Text;
      btn: Phaser.GameObjects.Rectangle;
      btnText: Phaser.GameObjects.Text;
    }
  >();
  private shopGoldLabel: Phaser.GameObjects.Text | null = null;
  /** 开始战斗的淡出转场（按钮按下动画完成后调用） */
  private startGameWithFade: () => void = () => this.scene.start("GameScene");
  private shopTotalLabel: Phaser.GameObjects.Text | null = null;
  private mainLayer!: Phaser.GameObjects.Container;
  private hero!: Phaser.GameObjects.Image;
  private heroBaseY = 0;
  /** 展示台可随角色换色的部件（光台/环绕光晕/法阵内环） */
  private showcaseTintables: Phaser.GameObjects.Image[] = [];
  private showcaseRing: Phaser.GameObjects.Arc | null = null;
  private heroFrame = 0;
  private heroTimer = 0;

  constructor() {
    super("MenuScene");
  }

  create(): void {
    this.meta = (this.registry.get("meta") as MetaProgress) ?? defaultMeta();
    createCharacterTextures(this);
    createIcons(this);
    createProjectileTextures(this);
    createWorldTextures(this);
    panelTexture(this, "shop_card", SHOP_CARD_W, SHOP_CARD_H, { radius: 14 });
    panelTexture(this, "menu_modal", 1080, 600, { radius: 20 });
    panelTexture(this, "menu_side", 440, 580, { radius: 20 });
    panelTexture(this, "stat_chip", 106, 46, { radius: 10 });
    this.mainLayer = this.add.container(0, 0).setDepth(3);
    this.drawBackdrop();
    this.drawTitle();
    this.drawHero();
    this.drawStats();
    this.drawPanel();
    this.drawFooter();
    bindFullscreenKey(this);

    this.sfx.startBgm(); // 单例 BGM：从战斗返回后无缝续播
    this.cameras.main.fadeIn(240, 5, 8, 18);
    this.input.once("pointerdown", () => {
      this.sfx.unlock();
      this.sfx.startBgm();
    });
    this.input.keyboard!.once("keydown", () => {
      this.sfx.unlock();
      this.sfx.startBgm();
    });
    // DEV 诊断：查看输入插件列表与命中顺序
    if (import.meta.env.DEV) {
      const inputList = (): Phaser.GameObjects.GameObject[] =>
        (this.input as unknown as { _list: Phaser.GameObjects.GameObject[] })._list;
      (window as unknown as Record<string, unknown>).__menuInput = () => ({
        list: inputList().map((o) =>
          (o as unknown as { texture?: { key?: string } }).texture?.key ??
          (o as unknown as { text?: string }).text ??
          o.constructor?.name),
        shop: !!this.shopContainer,
      });
      (window as unknown as Record<string, unknown>).__menuHit = () => {
        const p = this.input.activePointer;
        const over = this.input.manager.hitTest(p, inputList(), this.cameras.main);
        return { over: over.map((o) => ({
          key: (o as unknown as { texture?: { key?: string } }).texture?.key ?? o.constructor?.name,
          x: Math.round((o as unknown as { x: number }).x),
          y: Math.round((o as unknown as { y: number }).y),
          w: Math.round((o as unknown as { displayWidth: number }).displayWidth ?? 0),
          h: Math.round((o as unknown as { displayHeight: number }).displayHeight ?? 0),
          visible: (o as unknown as { visible: boolean }).visible,
        })) };
      };
    }
  }

  update(_t: number, deltaMs: number): void {
    // 主菜单英雄待机两帧动画 + 轻微呼吸浮动
    this.heroTimer += deltaMs;
    if (this.heroTimer >= 560) {
      this.heroTimer = 0;
      this.heroFrame = 1 - this.heroFrame;
      this.hero?.setTexture(this.heroFrame === 1 ? "player_1" : "player_0");
    }
    if (this.hero) {
      this.hero.y = this.heroBaseY + Math.sin(this.time.now * 0.0022) * 3;
    }
  }

  private drawBackdrop(): void {
    const s = this;
    // 纵向渐变底
    const bg = s.add.graphics().setDepth(0);
    for (let y = 0; y < GAME_HEIGHT; y += 4) {
      const t = y / GAME_HEIGHT;
      const r = Math.round(Phaser.Math.Linear(13, 24, t));
      const g = Math.round(Phaser.Math.Linear(16, 32, t));
      const b = Math.round(Phaser.Math.Linear(33, 64, t));
      bg.fillStyle(Phaser.Display.Color.GetColor(r, g, b), 1);
      bg.fillRect(0, y, GAME_WIDTH, 4);
    }
    // 两层视差星点
    for (let i = 0; i < 90; i++) {
      const layer = i % 2;
      const x = Phaser.Math.Between(0, GAME_WIDTH);
      const y = Phaser.Math.Between(0, GAME_HEIGHT);
      const star = s.add.circle(x, y, layer === 0 ? Phaser.Math.FloatBetween(0.6, 1.4) : Phaser.Math.FloatBetween(1.2, 2.2),
        layer === 0 ? 0x4a5cff : 0x8a9cff, Phaser.Math.FloatBetween(0.2, 0.8)).setDepth(1);
      this.stars.push(star);
      this.tweens.add({
        targets: star,
        y: y - Phaser.Math.Between(16, 70),
        alpha: 0.08,
        duration: Phaser.Math.Between(2600, 7000),
        repeat: -1,
        yoyo: true,
      });
    }
    // 漂浮符文
    const runes = ["✦", "◆", "✧", "◇", "✶"];
    for (let i = 0; i < 10; i++) {
      const x = Phaser.Math.Between(40, GAME_WIDTH - 40);
      const y = Phaser.Math.Between(60, GAME_HEIGHT - 120);
      const rune = s.add.text(x, y, runes[i % runes.length],
        { fontFamily: "'Press Start 2P', monospace", fontSize: "10px",
          color: "rgba(125,216,255,0.4)" }).setDepth(1);
      this.tweens.add({
        targets: rune,
        y: y - Phaser.Math.Between(30, 90),
        alpha: 0.05,
        angle: Phaser.Math.Between(-40, 40),
        duration: Phaser.Math.Between(4000, 9000),
        repeat: -1,
        yoyo: true,
        ease: "Sine.easeInOut",
      });
    }
    // 底部地平线剪影
    const ground = s.add.graphics().setDepth(2);
    ground.fillStyle(0x0a0e1c, 1);
    ground.fillRect(0, GAME_HEIGHT - 46, GAME_WIDTH, 46);
    ground.fillStyle(0x111830, 1);
    ground.fillRect(0, GAME_HEIGHT - 48, GAME_WIDTH, 3);
    // 边缘暗角：烘焙一次径向渐变，聚焦画面中心
    if (!s.textures.exists("menu_vignette")) {
      const canvas = document.createElement("canvas");
      canvas.width = GAME_WIDTH;
      canvas.height = GAME_HEIGHT;
      const ctx = canvas.getContext("2d")!;
      const grad = ctx.createRadialGradient(
        GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_HEIGHT * 0.42,
        GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH * 0.72,
      );
      grad.addColorStop(0, "rgba(4,6,14,0)");
      grad.addColorStop(1, "rgba(4,6,14,0.5)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
      s.textures.addCanvas("menu_vignette", canvas);
    }
    s.add.image(GAME_WIDTH / 2, GAME_HEIGHT / 2, "menu_vignette").setDepth(2);
  }

  private drawTitle(): void {
    const lx = 280;
    const glow = this.add.image(lx, 112, "soft_glow")
      .setScale(7, 2).setTint(0x6a5cff).setAlpha(0.26)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({
      targets: glow, alpha: 0.4, duration: 2600, yoyo: true, repeat: -1,
      ease: "Sine.easeInOut",
    });
    const title = this.add.text(lx, 112, "裂隙守望",
      textStyle(60, PALETTE.arcaneLight, { fontStyle: "bold" })).setOrigin(0.5);
    // 硬边像素投影（不用 blur+fill 阴影：会在字形后拖出一片紫色矩形）
    title.setShadow(3, 5, "#241a4a", 0, false, true);
    const sub = this.add.text(lx, 164, "R I F T   W A R D E N",
      pixelTextStyle(12, PALETTE.textFaint)).setOrigin(0.5);
    const tagline = this.add.text(lx, 194, "封印裂隙 · 守住最后的微光",
      textStyle(13, PALETTE.textDim)).setOrigin(0.5);
    const c = this.add.container(0, 0);
    c.add([glow, title, sub, tagline]);
    this.mainLayer.add(c);
    this.enterIn(c, { fromY: -18, delay: 0 });
  }

  private drawHero(): void {
    const cx = 280;
    const cy = 396;
    // 角色背光：撑起展示台的空间感
    const halo = this.add.image(cx, cy - 10, "soft_glow")
      .setScale(5.2, 6.2).setTint(0x6a5cff).setAlpha(0.15)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({
      targets: halo, alpha: 0.24, duration: 3000, yoyo: true, repeat: -1,
      ease: "Sine.easeInOut",
    });
    // 旋转法阵双环
    const ring = this.add.circle(cx, cy, 118, 0x000000, 0)
      .setStrokeStyle(2, 0x6a5cff, 0.42);
    this.tweens.add({ targets: ring, angle: 360, duration: 16000, repeat: -1 });
    const ring2 = this.add.circle(cx, cy, 94, 0x000000, 0)
      .setStrokeStyle(1.5, 0x7fd8ff, 0.35);
    this.tweens.add({ targets: ring2, angle: -360, duration: 11000, repeat: -1 });
    this.showcaseRing = ring2;
    // 法阵节点：环上四个小菱形随环旋转
    const ringDots = this.add.container(cx, cy);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      ringDots.add(
        this.add.rectangle(Math.cos(a) * 118, Math.sin(a) * 118, 7, 7, 0x9d8cff, 0.8)
          .setAngle(45),
      );
    }
    this.tweens.add({ targets: ringDots, angle: 360, duration: 16000, repeat: -1 });
    // 脚下光台
    const platform = this.add.image(cx, cy + 74, "soft_glow")
      .setScale(3.6, 0.85).setTint(0x8a7cff).setAlpha(0.32)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.hero = this.add.image(cx, cy, "player_0").setScale(5.4);
    this.heroBaseY = cy;
    // 环绕法球预览：光晕 + 法球成对随容器旋转
    const orbitHolder = this.add.container(cx, cy);
    const orbitHalos: Phaser.GameObjects.Image[] = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const ox = Math.cos(a) * 98;
      const oy = Math.sin(a) * 98;
      const halo = this.add.image(ox, oy, "soft_glow").setScale(0.55).setTint(0xb48cff)
        .setAlpha(0.5).setBlendMode(Phaser.BlendModes.ADD);
      orbitHalos.push(halo);
      orbitHolder.add(halo);
      orbitHolder.add(this.add.image(ox, oy, "ward_orb").setScale(1.8));
    }
    this.showcaseTintables = [platform, ...orbitHalos];
    this.applyShowcaseTint(
      CHARACTERS[((this.meta.character ?? "mage") as CharacterId)]?.tint ?? 0xbfb4ff,
    );
    this.tweens.add({ targets: orbitHolder, angle: 360, duration: 5200, repeat: -1 });

    const c = this.add.container(0, 0);
    c.add([halo, ring, ring2, ringDots, platform, this.hero, orbitHolder]);
    this.mainLayer.add(c);
    this.enterIn(c, { fromY: 20, delay: 90 });
  }

  /** 战绩芯片：图标 + 数值的小面板行，替代灰暗的文字条 */
  private drawStats(): void {
    const cx = 280;
    const y = 582;
    const fmtBest = () => {
      const m = Math.floor(this.meta.bestTime / 60);
      const s = this.meta.bestTime % 60;
      return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    };
    const defs: { label: string; value: () => string; gold?: boolean }[] = [
      { label: "金币", value: () => String(this.meta.gold), gold: true },
      { label: "最佳", value: fmtBest },
      { label: "最高击杀", value: () => String(this.meta.bestKills) },
      { label: "胜场", value: () => `${this.meta.victories}/${this.meta.runs}` },
    ];
    const xs = [-180, -60, 60, 180];
    const valueTexts: Phaser.GameObjects.Text[] = [];
    const c = this.add.container(0, 0);
    defs.forEach((d, i) => {
      const x = cx + xs[i];
      c.add(this.add.image(x, y, "stat_chip"));
      c.add(this.add.text(x, y - 11, d.label,
        pixelTextStyle(8, PALETTE.textDim)).setOrigin(0.5));
      const value = this.add.text(x + (d.gold ? 12 : 0), y + 11, d.value(),
        textStyle(15, d.gold ? PALETTE.gold : PALETTE.text)).setOrigin(0.5);
      valueTexts.push(value);
      c.add(value);
      if (d.gold) {
        c.add(this.add.image(x - 28, y + 11, "gold").setScale(0.9));
      }
    });
    this.mainLayer.add(c);
    this.enterIn(c, { fromY: 14, delay: 180 });
    this.events.on("refresh-meta", () => {
      defs.forEach((d, i) => {
        valueTexts[i].setText(d.value());
        valueTexts[i].setColor(d.gold ? PALETTE.gold : PALETTE.text);
      });
    });
  }

  /** 右侧出征面板：难度选择 + 主次按钮，构图重心从"中轴堆叠"改为"双栏" */
  private drawPanel(): void {
    const px = 950;
    const py = 366;
    // ── 面板静态视觉 ──
    const c = this.add.container(0, 0);
    c.add(this.add.image(px, py, "menu_side"));
    c.add(this.add.text(px, 118, "出 征 准 备",
      textStyle(22, PALETTE.arcaneLight, { fontStyle: "bold" })).setOrigin(0.5));
    c.add(this.add.rectangle(px - 132, 118, 74, 2, 0x6a5cff, 0.45).setOrigin(1, 0.5));
    c.add(this.add.rectangle(px + 132, 118, 74, 2, 0x6a5cff, 0.45).setOrigin(0, 0.5));
    // 面板左上 / 右下角括号装饰
    const bx = px - 220;
    const by = py - 290;
    c.add([
      this.add.rectangle(bx, by + 14, 26, 3, 0x9d8cff, 0.5).setOrigin(0, 0.5),
      this.add.rectangle(bx + 3, by + 14, 3, 26, 0x9d8cff, 0.5).setOrigin(0, 0),
      this.add.rectangle(px + 220, py + 276, 26, 3, 0x9d8cff, 0.5).setOrigin(1, 0.5),
      this.add.rectangle(px + 217, py + 276, 3, 26, 0x9d8cff, 0.5).setOrigin(1, 1),
    ]);
    c.add(this.add.text(px, 612, "金币全场通用 · 死亡也会保留",
      textStyle(13, PALETTE.textFaint)).setOrigin(0.5));
    // ── 模式切换：单人 / 双人合作（双人：左右分屏、方向键操作 P2）──
    this.mainLayer.add(c);
    this.enterIn(c, { fromX: 36, delay: 120 });

    const modeC = this.add.container(0, 0);
    this.mainLayer.add(modeC);
    const redrawMode = () => {
      modeC.removeAll(true);
      const coOn = this.meta.coOp === true;
      ([
        [false, "单 人"],
        [true, "双 人 合 作"],
      ] as const).forEach(([on, label], i) => {
        const x = px + (i - 0.5) * 192;
        const selected = coOn === on;
        const bg = this.add.rectangle(x, 152, 176, 34,
          selected ? 0x2a3a6e : 0x141b33, selected ? 1 : 0.85)
          .setStrokeStyle(2, selected ? 0x9d8cff : 0x2f3c66);
        const name = this.add.text(x, 152, label,
          textStyle(15, selected ? "#ffffff" : PALETTE.textDim)).setOrigin(0.5);
        modeC.add([bg, name]);
        bg.setInteractive({ useHandCursor: true });
        bg.on("pointerover", () => {
          if (!selected) {
            bg.setFillStyle(0x1d2748);
            this.sfx.uiHover();
          }
        });
        bg.on("pointerout", () => bg.setFillStyle(selected ? 0x2a3a6e : 0x141b33));
        bg.on("pointerdown", async () => {
          if (selected) return;
          this.meta.coOp = on;
          this.sfx.uiClick();
          redrawMode();
          await this.persistMeta();
        });
      });
    };
    redrawMode();

    const charC = this.add.container(0, 0);
    this.mainLayer.add(charC);
    const redrawChar = () => {
      charC.removeAll(true);
      const current = ((this.meta.character ?? "mage") as CharacterId) in CHARACTERS
        ? ((this.meta.character ?? "mage") as CharacterId)
        : "mage";
      (["mage", "ranger", "guardian"] as CharacterId[]).forEach((cid, i) => {
        const x = px + (i - 1) * 142;
        const selected = current === cid;
        const cdef = CHARACTERS[cid];
        const bg = this.add.rectangle(x, 204, 126, 56,
          selected ? 0x2a3a6e : 0x141b33, selected ? 1 : 0.85)
          .setStrokeStyle(2, selected ? 0x9d8cff : 0x2f3c66);
        const icon = this.add.image(x - 38, 204, `icon_${cdef.weapon}`).setScale(1.0);
        const name = this.add.text(x + 18, 204, cdef.name,
          textStyle(16, selected ? "#ffffff" : PALETTE.textDim)).setOrigin(0.5);
        charC.add([bg, icon, name]);
        bg.setInteractive({ useHandCursor: true });
        bg.on("pointerover", () => {
          if (!selected) {
            bg.setFillStyle(0x1d2748);
            this.sfx.uiHover();
          }
        });
        bg.on("pointerout", () => bg.setFillStyle(selected ? 0x2a3a6e : 0x141b33));
        bg.on("pointerdown", async () => {
          if (selected) return;
          this.meta.character = cid;
          this.sfx.uiClick();
          redrawChar();
          this.applyShowcaseTint(cdef.tint);
          await this.persistMeta();
        });
      });
      const sel = CHARACTERS[current];
      charC.add(this.add.text(px, 258,
        `${sel.weaponName} · ${sel.trait}`,
        textStyle(14, PALETTE.gold)).setOrigin(0.5));
    };
    redrawChar();

    // ── 难度三行（交互元素独立于面板容器，规避嵌套容器命中问题）──
    const ids: DifficultyId[] = ["easy", "normal", "hard"];
    const tierStars: Record<DifficultyId, string> = {
      easy: "★☆☆", normal: "★★☆", hard: "★★★",
    };
    const tierColor: Record<DifficultyId, number> = {
      easy: 0x46e6a0, normal: 0x7fd8ff, hard: 0xff7a6a,
    };
    const tierDesc: Record<DifficultyId, string> = {
      easy: "敌人更弱、刷怪更慢，适合熟悉走位",
      normal: "标准节奏，原汁原味的裂隙体验",
      hard: "敌人全面强化，金币收益 +20%",
    };
    const rowC = this.add.container(0, 0);
    this.mainLayer.add(rowC);
    const redraw = () => {
      rowC.removeAll(true);
      const current = (this.meta.difficulty ?? "normal") as DifficultyId;
      ids.forEach((id, i) => {
        const y = 300 + i * 46;
        const selected = current === id;
        const bg = this.add.rectangle(px, y, 372, 42,
          selected ? 0x2a3a6e : 0x141b33, selected ? 1 : 0.85)
          .setStrokeStyle(2, selected ? 0x9d8cff : 0x2f3c66);
        const marker = this.add.rectangle(px - 168, y, 8, 8, 0x9d8cff)
          .setAngle(45).setVisible(selected);
        const name = this.add.text(px - 148, y, DIFFICULTY[id].name,
          textStyle(18, selected ? "#ffffff" : PALETTE.textDim)).setOrigin(0, 0.5);
        const stars = this.add.text(px + 172, y, tierStars[id],
          textStyle(14, "#" + tierColor[id].toString(16).padStart(6, "0"),
            { fontStyle: "bold" })).setOrigin(1, 0.5);
        rowC.add([bg, marker, name, stars]);
        bg.setInteractive({ useHandCursor: true });
        bg.on("pointerover", () => {
          if (!selected) {
            bg.setFillStyle(0x1d2748);
            this.sfx.uiHover();
          }
        });
        bg.on("pointerout", () =>
          bg.setFillStyle(selected ? 0x2a3a6e : 0x141b33));
        bg.on("pointerdown", async () => {
          if (selected) return;
          this.meta.difficulty = id;
          this.sfx.uiClick();
          redraw();
          await this.persistMeta();
        });
      });
      // 详情只显示一行：选中档位的效果说明（三行各挂描述太吵）
      rowC.add(this.add.text(px, 424, tierDesc[current],
        textStyle(13, PALETTE.textDim)).setOrigin(0.5));
    };
    redraw();

    // ── 主 CTA：开始战斗 ──
    const ctaGlow = this.add.image(px, 482, "soft_glow")
      .setScale(2.7, 0.9).setTint(0x6a5cff).setAlpha(0.18)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({
      targets: ctaGlow, alpha: 0.32, duration: 1500, yoyo: true, repeat: -1,
      ease: "Sine.easeInOut",
    });
    const cta = this.add.container(0, 0);
    const ctaBtn = this.add.rectangle(px, 482, 372, 62, 0x4a5ccf)
      .setStrokeStyle(2, 0x9d8cff);
    const ctaLabel = this.add.text(px, 482, "开 始 战 斗",
      textStyle(23, "#ffffff", { fontStyle: "bold" })).setOrigin(0.5);
    cta.add([ctaLabel]);
    this.mainLayer.add([ctaGlow, ctaBtn, cta]);
    ctaBtn.setInteractive({ useHandCursor: true });
    ctaBtn.on("pointerover", () => {
      ctaBtn.setFillStyle(0x5a6ce0);
      this.tweens.add({ targets: ctaLabel, scale: 1.05, duration: 120 });
    });
    ctaBtn.on("pointerout", () => {
      ctaBtn.setFillStyle(0x4a5ccf);
      this.tweens.add({ targets: ctaLabel, scale: 1, duration: 120 });
    });
    ctaBtn.on("pointerdown", () => {
      this.sfx.uiClick();
      this.tweens.add({
        targets: [ctaBtn, ctaLabel], scale: 0.97, duration: 70, yoyo: true,
        onComplete: () => this.startGameWithFade(),
      });
    });

    // ── 次级按钮：永久强化 / 操作说明（并排，弱化层级）──
    const mk2 = (label: string, x: number, cb: () => void) => {
      const g = this.add.container(0, 0);
      const btn = this.add.rectangle(x, 550, 176, 50, 0x1d2748)
        .setStrokeStyle(1.5, 0x35436f);
      const labelObj = this.add.text(x, 550, label,
        textStyle(17, PALETTE.textDim)).setOrigin(0.5);
      g.add([labelObj]);
      this.mainLayer.add([btn, g]);
      btn.setInteractive({ useHandCursor: true });
      btn.on("pointerover", () => {
        btn.setFillStyle(0x27335c);
        btn.setStrokeStyle(1.5, 0x4a5ac0);
        labelObj.setColor(PALETTE.text);
        this.sfx.uiHover();
      });
      btn.on("pointerout", () => {
        btn.setFillStyle(0x1d2748);
        btn.setStrokeStyle(1.5, 0x35436f);
        labelObj.setColor(PALETTE.textDim);
      });
      btn.on("pointerdown", () => {
        this.sfx.uiClick();
        cb();
      });
    };
    mk2("永久强化", px - 97, () => this.openShop());
    mk2("操作说明", px + 97, () => this.openHelp());

    // CTA 与次级按钮共用淡出转场
    this.startGameWithFade = () => {
      this.cameras.main.fadeOut(280, 5, 8, 18);
      this.cameras.main.once("camerafadeoutcomplete", () =>
        this.scene.start("GameScene"),
      );
    };
  }

  /** 展示台换色：只染光效部件，精灵本体保持原色（乘法染色会把深色精灵涂糊） */
  private applyShowcaseTint(tint: number): void {
    this.showcaseTintables.forEach((o) => o.setTint(tint));
    this.showcaseRing?.setStrokeStyle(1.5, tint, 0.4);
  }

  /** 元数据持久化：注册表即时生效，磁盘写入失败不阻塞 UI（仅记录） */
  private async persistMeta(): Promise<void> {
    this.registry.set("meta", this.meta);
    try {
      await saveMeta(this.meta);
    } catch (e) {
      console.error("存档失败（本次修改仍已生效）", e);
    }
  }

  /** 入场演出：整组淡入 + 位移归位（用于静态区块容器） */
  private enterIn(
    c: Phaser.GameObjects.Container,
    opts: { delay?: number; fromY?: number; fromX?: number } = {},
  ): void {
    const { delay = 0, fromY = 0, fromX = 0 } = opts;
    const tx = c.x;
    const ty = c.y;
    c.setAlpha(0);
    c.setPosition(tx + fromX, ty + fromY);
    this.tweens.add({
      targets: c,
      alpha: 1,
      x: tx,
      y: ty,
      duration: 400,
      delay,
      ease: "Cubic.easeOut",
    });
  }

  private drawFooter(): void {
    const hint = this.add.text(GAME_WIDTH - 118, GAME_HEIGHT - 24, "按 F 进入全屏",
      textStyle(13, PALETTE.textFaint)).setOrigin(0.5);
    const ver = this.add.text(16, GAME_HEIGHT - 24, "v2.1 · 裂隙守望",
      pixelTextStyle(8, PALETTE.textFaint)).setOrigin(0, 0.5);
    this.mainLayer.add([hint, ver]);
  }

  private closeModals(): void {
    this.shopContainer?.destroy();
    this.shopContainer = null;
    this.shopRefs.clear();
    this.helpContainer?.destroy();
    this.helpContainer = null;
    this.mainLayer.setVisible(true);
  }

  private openShop(): void {
    if (this.shopContainer) return;
    this.closeModals();
    this.mainLayer.setVisible(false);
    const c = this.add.container(0, 0).setDepth(50);
    c.add(this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x05070f, 0.9).setOrigin(0, 0));
    const cx = GAME_WIDTH / 2;
    c.add(this.add.image(cx, GAME_HEIGHT / 2 + 6, "menu_modal"));
    c.add(this.add.text(cx, 92, "永 久 强 化",
      textStyle(32, PALETTE.gold, { fontStyle: "bold" })).setOrigin(0.5));
    // 标题装饰线
    c.add(this.add.rectangle(cx - 150, 92, 86, 2, 0xffd66a, 0.4).setOrigin(1, 0.5));
    c.add(this.add.rectangle(cx + 150, 92, 86, 2, 0xffd66a, 0.4).setOrigin(0, 0.5));
    c.add(this.add.text(cx, 126, "金币全场通用 · 死亡也会保留 · 购买立即生效",
      textStyle(14, PALETTE.textDim)).setOrigin(0.5));
    const goldLabel = this.add.text(cx + 448, 92, `◆ ${this.meta.gold}`,
      pixelTextStyle(13, PALETTE.gold)).setOrigin(0.5);
    c.add(goldLabel);
    this.shopGoldLabel = goldLabel;

    const ids = Object.keys(META_UPGRADES) as MetaUpgradeId[];
    ids.forEach((id, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = cx + (col - 1) * (SHOP_CARD_W + 40);
      const y = 244 + row * (SHOP_CARD_H + 26);
      this.buildShopRow(c, id, x, y);
    });
    // 底部累计统计：购买后随 refreshShop 原地更新
    this.shopTotalLabel = this.add.text(cx, 590, "",
      textStyle(14, PALETTE.textDim)).setOrigin(0.5);
    c.add(this.shopTotalLabel);
    c.add(this.add.text(cx, GAME_HEIGHT - 34, "点击空白处返回",
      textStyle(15, PALETTE.textDim)).setOrigin(0.5));
    c.list[0].setInteractive({ useHandCursor: true });
    (c.list[0] as Phaser.GameObjects.Rectangle).on("pointerdown", () => {
      this.closeModals();
    });
    this.shopContainer = c;
    this.refreshShop();
  }

  /** 单个强化卡：全部平铺在模态容器内绝对定位（嵌套容器会干扰指针命中优先级） */
  private buildShopRow(
    c: Phaser.GameObjects.Container,
    id: MetaUpgradeId,
    x: number,
    y: number,
  ): void {
    const def = META_UPGRADES[id];
    const level = this.meta.upgrades[id] ?? 0;
    const maxed = level >= def.max;
    const cost = maxed ? 0 : metaCost(id, level);
    const card = this.add.image(x, y, "shop_card");
    if (maxed) card.setTint(0x9a8a5a);
    // 图标徽章：金框局外强化图标
    c.add(this.add.image(x - 112, y - 70, `meta_${id}`).setScale(1.55));
    const name = this.add.text(x + 16, y - 70, def.name, textStyle(20, PALETTE.text))
      .setOrigin(0.5);
    const pips: Phaser.GameObjects.Rectangle[] = [];
    for (let i = 0; i < def.max; i++) {
      pips.push(this.add.rectangle(
        x - ((def.max - 1) * 13) / 2 + i * 13, y - 40, 8, 8,
        i < level ? 0xffd66a : 0x2a3550,
      ).setAngle(45));
    }
    const lvText = this.add.text(x, y - 14, `${level} / ${def.max} 级`,
      textStyle(14, PALETTE.textDim)).setOrigin(0.5);
    // 效果说明：让玩家知道每级买到什么
    const desc = this.add.text(x, y + 16, def.desc,
      textStyle(13, PALETTE.textDim, {
        wordWrap: { width: SHOP_CARD_W - 40, useAdvancedWrap: true },
      })).setOrigin(0.5);
    const btn = this.add.rectangle(x, y + 62, 170, 40, maxed ? 0x2a3550 : 0x2b3a8f)
      .setStrokeStyle(1, 0x9d8cff);
    const btnText = this.add.text(x, y + 62, maxed ? "已满级" : `◆ ${cost}`,
      textStyle(16, maxed ? PALETTE.textFaint : PALETTE.gold)).setOrigin(0.5);
    // 顺序：视觉元素先入容器，交互对象最后 setInteractive
    c.add([card, name, ...pips, lvText, desc, btn, btnText]);
    // 购买：乐观更新——先改内存并立刻刷新 UI，再后台持久化。
    // （此前 refreshShop 排在 await saveMeta 之后，IndexedDB 一旦写入慢/失败，
    //  整个 UI 更新被吞掉，看起来就像"点了不生效"）
    const tryBuy = async () => {
      const cur = this.meta.upgrades[id] ?? 0;
      const isMaxed = cur >= def.max;
      const need = isMaxed ? 0 : metaCost(id, cur);
      if (isMaxed || this.meta.gold < need) {
        this.tweens.add({ targets: btn, x: x + 6, duration: 40, yoyo: true, repeat: 3 });
        this.sfx.uiClick();
        return;
      }
      this.meta.gold -= need;
      this.meta.upgrades[id] = cur + 1;
      this.sfx.coin();
      this.refreshShop();
      this.events.emit("refresh-meta");
      try {
        await saveMeta(this.meta);
        this.registry.set("meta", this.meta);
      } catch (e) {
        console.error("永久强化存档失败（本次购买仍已生效）", e);
      }
    };
    btn.setInteractive({ useHandCursor: true });
    // 回调读取实时状态而非建卡快照，配合 refreshShop 原地更新
    btn.on("pointerover", () => {
      const cur = this.meta.upgrades[id] ?? 0;
      if (cur < def.max) btn.setFillStyle(0x3a4db0);
    });
    btn.on("pointerout", () => {
      const cur = this.meta.upgrades[id] ?? 0;
      btn.setFillStyle(cur >= def.max ? 0x2a3550 : 0x2b3a8f);
    });
    btn.on("pointerdown", tryBuy);
    // 整卡可点：点卡片任意处都触发购买，不再只有小按钮有反馈
    card.setInteractive({ useHandCursor: true });
    card.on("pointerdown", tryBuy);
    this.shopRefs.set(id, { card, pips, lvText, btn, btnText });
  }

  /** 购买后原地刷新所有卡片状态与金币显示（整间重建会造成明显卡顿） */
  private refreshShop(): void {
    if (this.shopGoldLabel) this.shopGoldLabel.setText(`◆ ${this.meta.gold}`);
    let total = 0;
    for (const [id, ref] of this.shopRefs) {
      const def = META_UPGRADES[id];
      const level = this.meta.upgrades[id] ?? 0;
      total += level;
      const maxed = level >= def.max;
      const cost = maxed ? 0 : metaCost(id, level);
      ref.pips.forEach((p, i) => p.setFillStyle(i < level ? 0xffd66a : 0x2a3550));
      ref.lvText.setText(`${level} / ${def.max} 级`);
      ref.btn.setFillStyle(maxed ? 0x2a3550 : 0x2b3a8f);
      ref.btnText.setText(maxed ? "已满级" : `◆ ${cost}`);
      ref.btnText.setColor(maxed ? PALETTE.textFaint : PALETTE.gold);
      ref.card.setTint(maxed ? 0x9a8a5a : 0xffffff);
    }
    if (this.shopTotalLabel) {
      const totalMax = Object.values(META_UPGRADES).reduce((s, d) => s + d.max, 0);
      this.shopTotalLabel.setText(`累计强化 ${total} / ${totalMax} 级 · 每一级都在下一局立刻生效`);
    }
  }

  private openHelp(): void {
    if (this.helpContainer) return;
    this.closeModals();
    this.mainLayer.setVisible(false);
    const c = this.add.container(0, 0).setDepth(50);
    const cx = GAME_WIDTH / 2;
    c.add(this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x05070f, 0.9).setOrigin(0, 0));
    // 模态面板：1080×600，中心 (640, 366)，内沿 x ∈ [126, 1154]
    c.add(this.add.image(cx, GAME_HEIGHT / 2 + 6, "menu_modal"));
    c.add(this.add.text(cx, 104, "操 作 说 明",
      textStyle(30, PALETTE.cyan)).setOrigin(0.5));
    // 标题装饰线
    c.add(this.add.rectangle(cx - 210, 104, 120, 2, 0x5ce1ff, 0.45).setOrigin(1, 0.5));
    c.add(this.add.rectangle(cx + 210, 104, 120, 2, 0x5ce1ff, 0.45).setOrigin(0, 0.5));

    /**
     * 结构化双栏：左栏操作要点（菱形子弹头逐行排布），
     * 右栏"关键词 + 说明"两段式对齐。每行独立对象，
     * 行距统一且长句自动折行，绝不溢出面板。
     * 栏宽 440：左栏 x=150（150+440=590 < 中线 640），右栏 x=700（700+440=1140 < 内沿 1154）。
     */
    const colW = 440;
    const colLX = 150;
    const colRX = 700;
    const headerY = 150;
    const bodyY = 186;
    const linePitch = 38;

    // 栏目标题：前置菱形标记 + 彩色标题
    for (const [hx, label, color] of [
      [colLX, "基 本 操 作", PALETTE.arcaneLight],
      [colRX, "大 世 界 要 素", PALETTE.arcaneLight],
    ] as const) {
      c.add(this.add.rectangle(hx - 16, headerY, 8, 8, 0x7fd8ff, 0.9).setAngle(45));
      c.add(this.add.text(hx, headerY, label,
        textStyle(19, color)).setOrigin(0, 0.5));
    }
    // 左栏：操作要点（子弹头逐行）
    const lines = [
      "WASD / 方向键 移动（触屏左下虚拟摇杆）",
      "武器自动锁定敌人攻击，无需手动开火",
      "拾取经验宝石升级，三选一构筑流派",
      "按 F 切换全屏，ESC 暂停，暂停内也可全屏",
      "存活 15 分钟并击败终阶魔像获胜",
    ];
    lines.forEach((line, i) => {
      const y = bodyY + i * linePitch;
      c.add(this.add.rectangle(colLX - 14, y, 6, 6, 0x7fd8ff, 0.8).setAngle(45));
      c.add(this.add.text(colLX, y, line,
        textStyle(16, PALETTE.text, {
          wordWrap: { width: colW - 20, useAdvancedWrap: true },
        })).setOrigin(0, 0.5));
    });

    // 右栏：关键词 + 说明 两段式（关键词亮色对齐列，说明暗色）
    const propLines: [string, string][] = [
      ["符文石柱", "实体掩体挡子弹，引 Boss 冲锋撞柱可眩晕"],
      ["奥术水晶", "武器可打碎，掉落经验宝石"],
      ["次级裂隙", "周期喷吐小怪，小地图红点标记"],
      ["四大区域", "翠影林地 · 赤岩焦土 · 幽蓝冰原 · 虚空裂界"],
      ["宝石分级", "越大越亮的宝石经验越多，Boss 掉大宝石"],
      ["Boss 技能", "先地面预警后爆发，走位可躲"],
    ];
    propLines.forEach(([kw, desc], i) => {
      const y = bodyY + i * linePitch;
      c.add(this.add.rectangle(colRX - 14, y, 6, 6, 0x9d8cff, 0.8).setAngle(45));
      c.add(this.add.text(colRX, y, kw,
        textStyle(16, PALETTE.text)).setOrigin(0, 0.5));
      c.add(this.add.text(colRX + 118, y, desc,
        textStyle(14, PALETTE.textDim, {
          wordWrap: { width: colW - 118, useAdvancedWrap: true },
        })).setOrigin(0, 0.5));
    });

    // ── 三张要点卡上移填满版面：左侧色条标识 + 标题 + 双行说明 ──
    panelTexture(this, "help_tip", 330, 96, { radius: 14 });
    const tips: { x: number; head: string; color: string; desc: string }[] = [
      {
        x: 295,
        head: "进化构筑",
        color: PALETTE.gold,
        desc: "满级武器 + 对应满级被动触发进化\n进化后仍可继续强化至 Lv5 圆满",
      },
      {
        x: 640,
        head: "连杀称号",
        color: PALETTE.cyan,
        desc: "2.5 秒内连续击杀累积连杀\n跨过档位弹出称号，一路杀到灭世狂澜",
      },
      {
        x: 985,
        head: "永久成长",
        color: PALETTE.arcaneLight,
        desc: "金币死亡保留，在永久强化中兑换战力\n困难难度金币收益 +20%",
      },
    ];
    for (const t of tips) {
      const chipY = 486;
      c.add(this.add.image(t.x, chipY, "help_tip"));
      // 左侧色条：颜色即主题
      c.add(this.add.rectangle(t.x - 150, chipY, 4, 60, Phaser.Display.Color.HexStringToColor(t.color).color, 0.9));
      c.add(this.add.text(t.x, chipY - 26, t.head,
        textStyle(16, t.color, { fontStyle: "bold" })).setOrigin(0.5));
      c.add(this.add.text(t.x, chipY + 4, t.desc,
        textStyle(13, PALETTE.textDim, {
          align: "center",
          lineSpacing: 8,
          wordWrap: { width: 290, useAdvancedWrap: true },
        })).setOrigin(0.5, 0));
    }

    c.add(this.add.text(cx, 614, "点击任意处返回",
      textStyle(15, PALETTE.textDim)).setOrigin(0.5));
    c.list[0].setInteractive();
    (c.list[0] as Phaser.GameObjects.Rectangle).on("pointerdown", () => {
      this.closeModals();
    });
    this.helpContainer = c;
  }
}

export async function bootMeta(game: Phaser.Game): Promise<void> {
  const meta = await loadMeta();
  game.registry.set("meta", meta);
  game.scene.start("MenuScene");
}
