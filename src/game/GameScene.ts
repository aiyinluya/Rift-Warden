import Phaser from "phaser";
import {
  GAME_WIDTH,
  GAME_HEIGHT,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  ZONES,
  enemyCurve,
  BOSS_TIMES,
  difficultyOf,
  EVO_MAX_LEVEL,
  COMBO_WINDOW_MS,
  COMBO_TIERS,
  COMBO_NAMES,
  COMBO_COLORS,
  CHARACTERS,
  type CharacterId,
  COOP_MERGE_DIST,
  COOP_SPLIT_DIST,
  COOP_ENEMY_HP,
  COOP_SPAWN_MULT,
} from "./config";
import { PALETTE, pixelTextStyle } from "./theme";
import { createCharacterTextures } from "./art/PixelArt";
import { createWorldTextures } from "./art/WorldArt";
import { createProjectileTextures } from "./art/ProjectileArt";
import { createIcons } from "./art/IconFactory";
import { Sfx } from "./Sfx";
import { Fx } from "./Fx";
import { RunState } from "./RunState";
import { HudLayer } from "./HudLayer";
import { Joystick } from "./Joystick";
import { ObjectPool } from "./ObjectPool";
import { PerfSampler } from "./Perf";
import { Player } from "./entities/Player";
import { Enemy } from "./entities/Enemy";
import { Projectile, type ProjectileConfig } from "./entities/Projectile";
import { Pickup, type PickupKind } from "./entities/Pickup";
import { FloatingTextPool } from "./entities/FloatingText";
import { pickEnemyKind } from "./data/enemies";
import { WEAPONS, EVOLUTIONS, STARTER_WEAPON } from "./data/weapons";
import { PASSIVES } from "./data/passives";
import type { EnemyKind } from "./types";
import { saveMeta } from "./storage";
import {
  WeaponSystem,
  Orb,
  type WeaponSource,
  type WeaponHost,
} from "./WeaponSystem";
import { BossSkills } from "./BossSkills";
import { WorldProps } from "./WorldProps";
import { bindFullscreenKey } from "./Fullscreen";
import type { HudSnapshot, MetaProgress, UpgradeChoice } from "./types";

const MAX_ENEMIES = 120;
/** 双人局部升级卡的自动选择时限：倒计时结束随机选一张，战斗不中断 */
const LOCAL_AUTO_PICK_MS = 8000;

export class GameScene extends Phaser.Scene implements WeaponHost {
  player!: Player;
  state!: RunState;
  fx!: Fx;
  sfx = Sfx.instance;
  projectiles!: Phaser.Physics.Arcade.Group;
  orbs!: Phaser.Physics.Arcade.Group;
  private enemies!: Phaser.Physics.Arcade.Group;
  private pickups!: Phaser.Physics.Arcade.Group;
  private projectilePool!: ObjectPool<Projectile>;
  private pickupPool!: ObjectPool<Pickup>;
  private floaters!: FloatingTextPool;
  private shadowLayer!: Phaser.GameObjects.Graphics;
  private barLayer!: Phaser.GameObjects.Graphics;
  private weapons!: WeaponSystem;
  private hud!: HudLayer;
  private joystick!: Joystick;
  private burst!: Phaser.GameObjects.Particles.ParticleEmitter;
  /** 每帧复用的活跃敌人列表，避免 filter 重复分配 */
  private enemyList: Enemy[] = [];
  private spawnAcc = 0;
  private hudAcc = 0;
  private elapsed = 0;
  private paused = false;
  private menuPaused = false;
  private ended = false;
  private boss: Enemy | null = null;
  private bossIndex = -1;
  private bossSkills!: BossSkills;
  private worldProps!: WorldProps;
  private pendingLevelUps = 0;
  /** 双人局部升级卡的自动选卡定时器（手动选卡/换卡时撤销） */
  private localAutoPick: Phaser.Time.TimerEvent | null = null;
  /** 最近一次升级卡的选项 id，供 DEV 测试定位进化卡 */
  private lastChoiceIds: string[] = [];
  private meta!: MetaProgress;
  private stressMode = false;
  /** 氛围粒子发射器（每群系一个，发射区跟随摄像机） */
  private motes: Phaser.GameObjects.Particles.ParticleEmitter[] = [];
  private moteRects: Phaser.Geom.Rectangle[] = [];
  private lastGemSfx = 0;
  /** 顿帧（hit-stop）：以真实时间冻结世界，强化关键命中的打击感 */
  private freezeUntil = 0;
  private lastFreezeAt = 0;
  private lastPunchAt = 0;
  private zoomTween: Phaser.Tweens.Tween | null = null;
  // ── 本地双人（方案 C：单世界 + 动态左右分屏）──
  private coop = false;
  private p2: Player | null = null;
  /** P2 独立成长状态：XP/等级/武器/被动/血量全部与 P1 分开（stats.hp 即 P2 血池） */
  private p2State: RunState | null = null;
  /** 共享金币池：双人拾取同一钱包 */
  private sharedGold = 0;
  /** 每名玩家各自的待升级次数（独立三选一队列） */
  private pendingBy = new Map<"p1" | "p2", number>();
  private p2Down = false;
  private p1Down = false;
  private cam2: Phaser.Cameras.Scene2D.Camera | null = null;
  /** true = 左右分屏；false = 合并为全屏跟随存活者 */
  private splitMode = false;
  /** 全局弹窗（升级/暂停/结算）期间强制合并视口，避免内容被分屏线切开 */
  private modalOverride = false;
  /** 合并视口的跟随锚点：停在两人中点，保证两位玩家永远同屏可见 */
  private coopAnchor: Phaser.GameObjects.Container | null = null;
  /** 头顶浮空血条：P1/P2 同款同尺寸（bg + 主条 + LV），谁倒下隐藏谁的 */
  private floatBars = new Map<"p1" | "p2", {
    bar: Phaser.GameObjects.Container;
    fill: Phaser.GameObjects.Rectangle;
    lv: Phaser.GameObjects.Text;
  }>();
  private splitLine: Phaser.GameObjects.Rectangle | null = null;
  /** 连杀窗口内的击杀累积与档位进度 */
  private combo = 0;
  private comboTier = -1;
  private lastKillAt = 0;
  /** 弹道拖尾共享绘制层（加色混合，所有投射物共用一个 Graphics） */
  private trailGfx!: Phaser.GameObjects.Graphics;
  perf = new PerfSampler();

  constructor() {
    super("GameScene");
  }

  create(): void {
    this.meta = this.registry.get("meta") as MetaProgress;
    this.ended = false;
    this.paused = false;
    this.menuPaused = false;
    this.elapsed = 0;
    this.spawnAcc = 0;
    this.boss = null;
    this.bossIndex = -1;
    this.pendingLevelUps = 0;
    this.pendingBy.clear();
    this.sharedGold = 0;
    this.enemyList.length = 0;
    this.lastGemSfx = 0;

    createCharacterTextures(this);
    createWorldTextures(this);
    createProjectileTextures(this);
    createIcons(this);

    // 物理世界是 game 级单例：上一局暂停/结算时可能处于 pause，
    // 新场景必须显式恢复，否则开局全员静止
    this.physics.resume();
    // 物理世界 = 大世界边界，玩家与敌人均被约束在内
    this.physics.world.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.paintGround();
    this.add
      .image(0, 0, "vignette")
      .setOrigin(0, 0)
      .setDisplaySize(GAME_WIDTH, GAME_HEIGHT)
      .setDepth(45)
      .setScrollFactor(0);

    const character = ((this.meta.character ?? "mage") as CharacterId) in CHARACTERS
      ? ((this.meta.character ?? "mage") as CharacterId)
      : "mage";
    this.state = new RunState(this.meta, character);
    this.player = new Player(this, WORLD_WIDTH / 2, WORLD_HEIGHT / 2, CHARACTERS[character].tint);
    // 双人模式：P2 用方向键，血池并入 p2State.stats.hp，初始与 P1 并肩出生
    this.coop = this.meta.coOp === true;
    if (this.coop) {
      // 双人：P2 拿到完全独立的一份成长状态（同角色起步，XP/武器/被动/血量分开）
      this.p2State = new RunState(this.meta, character);
      this.p2 = new Player(
        this, WORLD_WIDTH / 2 + 48, WORLD_HEIGHT / 2,
        CHARACTERS[character].tint, "arrows",
      );
    }
    this.enemies = this.physics.add.group();
    this.projectiles = this.physics.add.group();
    this.orbs = this.physics.add.group();
    this.pickups = this.physics.add.group();

    // 对象池：预热一批高频对象，运行时只复用不分配
    this.projectilePool = new ObjectPool<Projectile>(
      () => {
        const p = new Projectile(this);
        this.projectiles.add(p);
        return p;
      },
      16,
    );
    this.pickupPool = new ObjectPool<Pickup>(
      () => {
        const k = new Pickup(this);
        this.pickups.add(k);
        return k;
      },
      24,
    );
    this.floaters = new FloatingTextPool(this, 48);

    this.fx = new Fx(this);
    this.weapons = new WeaponSystem(this);
    this.bossSkills = new BossSkills(this, {
      getBoss: () => this.boss,
      getPlayer: () => this.nearestAlivePlayerObj(),
      spawnMinions: (n) => this.spawnMinions(n),
      hurtPlayer: (amount) => this.damagePlayer(amount, this.nearestAliveWho()),
      roar: () => this.sfx.bossRoar(),
    });
    this.joystick = new Joystick(this);
    this.hud = new HudLayer(this);

    // 大世界道具：石柱掩体 / 可破坏水晶 / 喷怪裂隙 / 骸骨装饰，局局随机布局
    this.worldProps = new WorldProps(this, {
      spawnEnemyAt: (x, y) => this.spawnEnemyAt(x, y),
      dropGems: (x, y, n) => {
        for (let i = 0; i < n; i++) this.dropPickup(x, y, "gem", 6);
      },
      onShatter: (x, y) => {
        this.fx.burst(x, y, 0xb79bff, 16, this.burst);
        this.sfx.kill();
      },
      enemyCapReached: () => this.enemies.getLength() >= MAX_ENEMIES,
    });

    // 共享渲染层：所有敌人阴影/血条各用一个 Graphics 批量绘制
    this.shadowLayer = this.add.graphics().setDepth(4);
    this.barLayer = this.add.graphics().setDepth(15);
    // 弹道拖尾层：压在投射物（depth 8）之下、敌人之上，加色混合发亮
    this.trailGfx = this.add.graphics().setDepth(7).setBlendMode(Phaser.BlendModes.ADD);

    this.burst = this.add
      .particles(0, 0, "particle", {
        speed: { min: 50, max: 180 },
        lifespan: 400,
        quantity: 1,
        scale: { start: 1.3, end: 0 },
        emitting: false,
      })
      .setDepth(25);

    this.physics.add.overlap(this.projectiles, this.enemies, (p, e) =>
      this.onProjectileHit(p as Projectile, e as Enemy),
    );
    this.physics.add.overlap(this.orbs, this.enemies, (o, e) =>
      this.onOrbHit(o as Phaser.GameObjects.Sprite, e as Enemy),
    );
    this.physics.add.overlap(this.player, this.enemies, (_p, e) =>
      this.onPlayerHit(e as Enemy),
    );
    // 拾取归属由宝石的 owner（每帧更新的最近玩家）决定：宝石飞向主人的途中
    // 穿过邻居的碰撞体时必须忽略，否则并肩刷怪时经验会被邻居抢走
    this.physics.add.overlap(this.player, this.pickups, (_p, k) => {
      const kk = k as Pickup;
      if ((kk.owner ?? "p1") === "p1") this.onPickup(kk, "p1");
    });
    if (this.p2) {
      this.physics.add.overlap(this.p2, this.enemies, (_p, e) =>
        this.onPlayerHit(e as Enemy, "p2"),
      );
      this.physics.add.overlap(this.p2, this.pickups, (_p, k) => {
        const kk = k as Pickup;
        if (kk.owner === "p2") this.onPickup(kk, "p2");
      });
      this.physics.add.collider(this.p2, this.worldProps.solidGroup);
    }
    // 大世界固体：玩家/敌人被石柱与未碎水晶阻挡，投射物命中被吞或打碎水晶
    this.physics.add.collider(this.player, this.worldProps.solidGroup);
    this.physics.add.collider(this.enemies, this.worldProps.solidGroup, (e, s) =>
      this.onEnemySolid(e as Enemy, s),
    );
    this.physics.add.overlap(this.projectiles, this.worldProps.solidGroup, (p, s) => {
      const proj = p as Projectile;
      if (!proj.active) return;
      this.worldProps.hitSolid(s as Phaser.Types.Physics.Arcade.GameObjectWithBody);
      this.projectilePool.release(proj);
    });

    // 摄像机在大世界内平滑跟随玩家，HUD/暗角固定在屏幕上（scrollFactor=0）
    this.cameras.main
      .setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT)
      .startFollow(this.player, true, 0.12, 0.12)
      .setLerp(0.14, 0.14);

    this.spawnAmbientMotes();
    // 场景淡入：从主菜单/结算过渡更柔和
    this.cameras.main.fadeIn(280, 5, 8, 18);

    // 双人：第二相机（右半视口）+ 双人浮空血条 + 中点跟随锚点；HUD 只渲染在主相机
    if (this.coop) {
      this.cam2 = this.cameras.add(0, 0, GAME_WIDTH, GAME_HEIGHT, false, "p2cam");
      this.cam2.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
      // 出生时两人并肩 → 合并态：P2 视口必须立即可见关闭。
      // 否则 cam2 以全屏视口停在 (0,0) 盖住主相机——玩家与 HUD 全部"消失"。
      this.cam2.setVisible(false);
      // 分屏分隔线：只在左右分屏时可见
      this.splitLine = this.add
        .rectangle(GAME_WIDTH / 2 - 1, 0, 2, GAME_HEIGHT, 0x0a0e1e, 0.92)
        .setOrigin(0, 0).setScrollFactor(0).setDepth(46).setVisible(false);
      this.applyCam2HudIgnores();
      // 合并视口镜头停在两人中点（跟随该锚点），两人都留在屏幕内
      this.coopAnchor = this.add.container(0, 0).setVisible(false);
      this.cameras.main.startFollow(this.coopAnchor, true, 0.12, 0.12);
      // 双人 HUD 形态：经验条改为两条局部条（跟在血条后面）、隐藏底部全宽条
      this.hud.setCoopMode(true);
      // 双人浮空血条：P1/P2 同款同尺寸，出生时并肩也一眼分清各自血量
      this.floatBars.set("p1", this.makeFloatBar());
      this.floatBars.set("p2", this.makeFloatBar());
    }

    this.input.once("pointerdown", () => {
      this.sfx.unlock();
      this.sfx.startBgm();
    });
    this.input.keyboard!.once("keydown", () => {
      this.sfx.unlock();
      this.sfx.startBgm();
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.sfx.stopBgm();
      this.bossSkills.clear();
      this.projectilePool.releaseAll();
      this.pickupPool.releaseAll();
    });
    this.input.keyboard!.on("keydown-ESC", () => this.togglePause());
    bindFullscreenKey(this);
    if (import.meta.env.DEV) {
      window.__spawnBoss = () => {
        this.bossIndex = Math.max(this.bossIndex, 0);
        const curve = this.curve();
        const pos = this.edgePosition();
        const boss = new Enemy(this, pos.x, pos.y, "boss", curve.hpMult, 0, curve.damageMult, 0);
        this.enemies.add(boss);
        this.boss = boss;
        this.sfx.bossRoar();
      };
      // 测试用：强制 Boss 立即施法（nova/summon/charge），返回技能名
      window.__bossCast = (kind?: string) =>
        this.bossSkills.forceCast(kind as "nova" | "summon" | "charge" | undefined) ?? null;
      // 测试用：当前 Boss 预警区数量
      window.__bossHazards = () => this.bossSkills.activeHazards;
      // 测试用：敲碎第一座水晶 / 立即触发裂隙喷怪 / 眩晕当前 Boss
      window.__breakCrystal = () => this.worldProps.debugShatterFirstCrystal();
      window.__primeRifts = () => this.worldProps.debugPrimeRifts();
      window.__stunBoss = () => {
        if (!this.boss?.active) return false;
        this.boss.applyStun(2600);
        return this.boss.isStunned;
      };
      // 测试用：大世界尺寸、摄像机滚动、道具布局与玩家坐标
      window.__world = () => ({
        world: { w: WORLD_WIDTH, h: WORLD_HEIGHT },
        cam: {
          x: Math.round(this.cameras.main.scrollX),
          y: Math.round(this.cameras.main.scrollY),
        },
        player: { x: Math.round(this.player.x), y: Math.round(this.player.y) },
        seed: this.worldProps.seed,
        counts: this.worldProps.counts,
        props: this.worldProps.minimapData(),
      });
      window.__stress = (on: boolean) => {
        this.stressMode = on;
      };
      // 美术/测试用：在玩家附近刷一只指定类型敌人
      window.__spawnKind = (kind: string) => {
        const curve = this.curve();
        const a = Math.random() * Math.PI * 2;
        const r = 120 + Math.random() * 80;
        const enemy = new Enemy(
          this,
          Phaser.Math.Clamp(this.player.x + Math.cos(a) * r, 20, WORLD_WIDTH - 20),
          Phaser.Math.Clamp(this.player.y + Math.sin(a) * r, 20, WORLD_HEIGHT - 20),
          kind as EnemyKind,
          curve.hpMult,
          0,
          curve.damageMult,
        );
        this.enemies.add(enemy);
      };
      // 测试用：玩家与最近敌人的中心距离（分离环回归验证）
      window.__minEnemyDist = () => {
        let min = Infinity;
        this.enemies.children.iterate((child) => {
          const e = child as Enemy;
          if (e?.active) {
            min = Math.min(
              min,
              Phaser.Math.Distance.Between(this.player.x, this.player.y, e.x, e.y),
            );
          }
          return true;
        });
        return Number.isFinite(min) ? min : -1;
      };
      // 测试用：把指定武器（默认起始武器）与对应被动拉满，下一次升级必出进化卡
      window.__forceEvolve = (weaponId: string = STARTER_WEAPON) => {
        const def = WEAPONS[weaponId];
        if (!def?.evolveWith) return [];
        this.state.weapons.set(weaponId, {
          id: weaponId,
          level: def.maxLevel,
          evolved: false,
        });
        this.state.passives.set(def.evolveWith, {
          id: def.evolveWith,
          level: PASSIVES[def.evolveWith].maxLevel,
        });
        this.queueLevelUp(1);
        return this.lastChoiceIds;
      };
      // 测试用：直接暴露局内状态机，驱动纯逻辑边界测试
      window.__state = () => this.state;
      // 测试用：直接加经验，返回触发的升级次数
      window.__grantXp = (amount: number) => {
        const ups = this.state.grantXp(amount);
        if (ups > 0) this.queueLevelUp(ups);
        this.pushHud();
        return ups;
      };
      // 测试用：触发阵亡结算
      window.__killPlayer = (who: "p1" | "p2" = "p1") => {
        if (who === "p2" && this.p2) {
          this.p2State!.stats.hp = 0;
          this.playerDown("p2");
          return;
        }
        this.p1Down = true;
        if (this.coop && this.p2 && !this.p2Down) {
          // 双人：P1 倒下先合并镜头到 P2，双方皆倒才结算
          this.setPlayerVisible(this.player, false);
          this.applyCameraLayout();
          this.floaters.info(this.p2.x, this.p2.y - 40, "P1 倒下！", "#ff6b66");
          return;
        }
        this.finishRun(false);
      };
      window.__grantXpP2 = (n: number) => {
        if (!this.p2State || this.p2Down) return;
        const ups = this.p2State.grantXp(n);
        if (ups > 0) this.queueLevelUp(ups, "p2");
        this.pushHud();
      };
      window.__damageP2 = (n: number) => {
        if (!this.p2 || !this.p2State || this.p2Down) return;
        this.damagePlayer(n, "p2");
      };
      // 测试用：暴露 P2 的独立成长状态（护甲/血量上限独立性断言）
      window.__p2State = () => this.p2State;
      // 测试用：在指定玩家脚下掉 n 颗经验宝石（走真实磁吸/拾取/归属链路）
      window.__dropGem = (who: "p1" | "p2" = "p1", n: number = 1) => {
        const pl = who === "p1" ? this.player : this.p2;
        if (!pl) return;
        for (let i = 0; i < n; i++) {
          this.dropPickup(
            pl.x + Phaser.Math.Between(-36, 36),
            pl.y + Phaser.Math.Between(-36, 36),
            "gem",
            3,
          );
        }
      };
      window.__teleportP2 = (dx: number, dy: number) => {
        if (!this.p2 || this.p2Down) return;
        this.p2.setPosition(
          Phaser.Math.Clamp(this.p2.x + dx, 24, WORLD_WIDTH - 24),
          Phaser.Math.Clamp(this.p2.y + dy, 24, WORLD_HEIGHT - 24),
        );
      };
      window.__coopState = () => ({
        enabled: this.coop,
        split: this.splitMode,
        p1: {
          hp: this.state.stats.hp,
          maxHp: this.state.stats.maxHp,
          level: this.state.level,
          x: this.player.x,
          y: this.player.y,
          down: this.p1Down,
        },
        p2: this.p2 && this.p2State
          ? {
              hp: this.p2State.stats.hp,
              maxHp: this.p2State.stats.maxHp,
              level: this.p2State.level,
              x: this.p2.x,
              y: this.p2.y,
              down: this.p2Down,
            }
          : null,
      });
      // 测试用：触发胜利结算
      window.__winRun = () => this.finishRun(true);
      // 测试用：往共享金币池注入金币（局内金币统一走 sharedGold）
      window.__addGold = (n: number) => {
        this.sharedGold += n;
        this.pushHud();
      };
      window.__perfReport = () => this.perf.report();
    }
    this.pushHud();
  }

  update(_t: number, deltaMs: number): void {
    if (this.paused || this.menuPaused || this.ended) {
      // 暂停/结束时主循环早退，但诊断钩子仍需反映最新状态，供自动化测试断言
      if (import.meta.env.DEV) this.writeDiag();
      return;
    }
    // 顿帧：世界短暂冻结（真实时间），时间/经验/刷怪一并暂停，落帧极具重量感
    const nowReal = performance.now();
    if (nowReal < this.freezeUntil) {
      if (import.meta.env.DEV) this.writeDiag();
      return;
    }
    // 连杀超时归零
    if (this.combo > 0 && this.time.now - this.lastKillAt > COMBO_WINDOW_MS) {
      this.combo = 0;
      this.comboTier = -1;
      this.hud.setCombo(0, "#ffd66a");
    }
    const tStart = performance.now();
    const d = deltaMs / 1000;
    this.elapsed += d;

    this.perf.measure("player", () => {
      if (!this.p1Down) {
        this.player.update(0, deltaMs, this.state.stats);
        this.player.setJoystickVector(this.joystick.vector);
      }
      if (this.p2 && !this.p2Down && this.p2State) {
        this.p2.update(0, deltaMs, this.p2State.stats);
      }
      // 合并视口：锚点停在两人中点（下一帧镜头平滑追上），两人都不出屏
      if (this.coopAnchor && this.p2 && !this.splitMode &&
        !this.p1Down && !this.p2Down) {
        this.coopAnchor.setPosition(
          (this.player.x + this.p2.x) / 2,
          (this.player.y + this.p2.y) / 2,
        );
      }
      this.applyCameraLayout();
    });
    this.perf.measure("spawn", () => {
      this.checkBossSpawn();
      this.updateSpawner(deltaMs);
      this.worldProps.update();
    });
    this.perf.measure("weapons", () => {
      this.weapons.setSources(this.weaponSources());
      this.weapons.update(deltaMs);
    });
    this.perf.measure("bossSkills", () => this.bossSkills.update(deltaMs));

    // 每帧重建一次活跃敌人缓存，后续所有查询复用，零额外数组分配
    this.enemyList.length = 0;
    this.perf.measure("enemyAI", () => {
      this.enemies.children.iterate((child) => {
        const e = child as Enemy;
        if (e?.active) {
          const t = this.nearestAlivePlayer(e.x, e.y);
          e.chase(t.x, t.y, deltaMs);
          this.enemyList.push(e);
        }
        return true;
      });
    });
    this.renderEnemyOverlays();

    this.perf.measure("projectiles", () => {
      this.projectiles.children.iterate((child) => {
        const p = child as Projectile;
        if (p?.active) {
          p.steer(deltaMs, { x: this.player.x, y: this.player.y });
          if (p.isExpired) this.projectilePool.release(p);
        }
        return true;
      });
      this.renderTrails();
    });
    this.perf.measure("pickups", () => {
      this.pickups.children.iterate((child) => {
        const k = child as Pickup;
        if (k?.active) {
          const t = this.nearestAlivePlayer(k.x, k.y);
          k.updateMagnet(t.x, t.y, this.state.stats.pickupRange, deltaMs, t.who);
        }
        return true;
      });
    });

    this.perf.measure("hud", () => {
      this.hudAcc += deltaMs;
      if (this.hudAcc >= 120) {
        this.hudAcc = 0;
        // BGM 危险层：Boss 战或任一存活玩家低血量时切换到紧张的音阶与更密的打点
        const p1Ratio = this.state.stats.hp / Math.max(1, this.state.stats.maxHp);
        const p2Ratio =
          this.p2State && !this.p2Down
            ? this.p2State.stats.hp / Math.max(1, this.p2State.stats.maxHp)
            : 1;
        this.sfx.setDanger(
          !!this.boss?.active || Math.min(p1Ratio, p2Ratio) < 0.35,
        );
        this.updateFloatBars();
        this.pushHud();
        // 小地图双份：视野框永远以各自玩家为中心（框跟着人走，不跟相机）。
        // 框尺寸 = 当前视口模式下的等效视野：合并全屏 / 分屏半屏。
        const cam = this.cameras.main;
        const worldData = {
          world: { w: WORLD_WIDTH, h: WORLD_HEIGHT },
          boss: this.boss?.active ? { x: this.boss.x, y: this.boss.y } : null,
          props: this.worldProps.minimapData(),
        };
        const p2Alive = this.coop && this.p2 && !this.p2Down && !this.p1Down;
        const viewW = this.splitMode ? cam.width : GAME_WIDTH;
        const viewH = cam.height;
        this.hud.updateMinimap(
          {
            ...worldData,
            cam: {
              x: this.player.x - viewW / 2,
              y: this.player.y - viewH / 2,
              w: viewW,
              h: viewH,
            },
            self: { x: this.player.x, y: this.player.y },
            selfColor: 0xffd66b,
            mate: p2Alive ? { x: this.p2!.x, y: this.p2!.y } : null,
          },
          this.splitMode && p2Alive && this.cam2
            ? {
                ...worldData,
                cam: {
                  x: this.p2!.x - this.cam2.width / 2,
                  y: this.p2!.y - this.cam2.height / 2,
                  w: this.cam2.width,
                  h: this.cam2.height,
                },
                self: { x: this.p2!.x, y: this.p2!.y },
                selfColor: 0x4de8d8,
                mate: { x: this.player.x, y: this.player.y },
              }
            : undefined,
        );
      }
    });
    this.perf.tick();
    if (import.meta.env.DEV) {
      window.__frameMs = Math.round((performance.now() - tStart) * 100) / 100;
    }
  }

  /**
   * 战场地皮 v3：四大生物群系按象限铺底（tileSprite 零逐帧开销），
   * 边界 320px 内用邻区地砖随机过渡 + 全图点缀装饰；
   * 世界中心铺封印广场法阵，玩家出生即有仪式感。
   */
  private paintGround(): void {
    const T = 64;
    const midX = WORLD_WIDTH / 2;
    const midY = WORLD_HEIGHT / 2;
    // ZONES 顺序：0 翠影(西北) 1 赤岩(东北) 2 幽蓝(西南) 3 虚空(东南)
    const baseKeys = ["ground_grove", "ground_ember", "ground_frost", "ground_void"];
    const quad = (x: number, y: number) => (x < midX ? 0 : 1) + (y < midY ? 0 : 2);
    const rect = (x: number, y: number, w: number, h: number, key: string) =>
      this.add.tileSprite(x, y, w, h, key).setOrigin(0, 0).setDepth(-10);
    rect(0, 0, midX, midY, baseKeys[0]);
    rect(midX, 0, WORLD_WIDTH - midX, midY, baseKeys[1]);
    rect(0, midY, midX, WORLD_HEIGHT - midY, baseKeys[2]);
    rect(midX, midY, WORLD_WIDTH - midX, WORLD_HEIGHT - midY, baseKeys[3]);

    // 边界噪声混合：让四个群系的过渡带不是一条生硬直线
    let seed = (Date.now() ^ 0x51ed270b) >>> 0;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const BLEND = 320;
    const cols = Math.ceil(WORLD_WIDTH / T);
    const rows = Math.ceil(WORLD_HEIGHT / T);
    const decorKeys = [
      ["decor_grove_1", "decor_grove_2", "decor_grove_3"],
      ["decor_ember_1", "decor_ember_2", "decor_ember_3"],
      ["decor_frost_1", "decor_frost_2", "decor_frost_3"],
      ["decor_void_1", "decor_void_2", "decor_void_3"],
    ];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * T + T / 2;
        const y = r * T + T / 2;
        const z = quad(x, y);
        // 邻区过渡：越靠近中线，越可能铺邻区砖
        const nearX = Math.abs(x - midX);
        const nearY = Math.abs(y - midY);
        if (nearX < BLEND || nearY < BLEND) {
          const p = 1 - Math.min(nearX, nearY) / BLEND;
          if (rnd() < p * 0.72) {
            // 跨越中线取邻象限：象限编号 0西北 1东北 2西南 3东南，
            // 横向 ±1、纵向 +2（+2 mod 4 自身即逆）恰好对应相邻象限
            const nz = nearX <= nearY
              ? (z + (x < midX ? 1 : 3)) % 4
              : (z + 2) % 4;
            // 距中线越近透明度越高，过渡带呈现平滑的群系交融而非硬拼接
            this.add
              .image(c * T + T / 2, r * T + T / 2, baseKeys[nz])
              .setDepth(-9)
              .setAlpha(0.45 + 0.45 * p);
            continue;
          }
        }
        // 群系点缀：约 1/3 格子放一个装饰
        if (rnd() < 0.3) {
          const keys = decorKeys[z];
          const key = keys[Math.floor(rnd() * keys.length)];
          const img = this.add
            .image(x + (rnd() - 0.5) * T * 0.7, y + (rnd() - 0.5) * T * 0.7, key)
            .setDepth(-9)
            .setAlpha(0.62 + rnd() * 0.33)
            .setScale(0.85 + rnd() * 0.5);
          if (rnd() < 0.5) img.setFlipX(true);
        }
      }
    }
    // 中央封印广场
    this.add.image(midX, midY, "plaza_seal").setDepth(-8).setAlpha(0.95);
  }

  /** 氛围漂浮粒子：每群系一种颜色，发射区每帧对齐摄像机视野 */
  private spawnAmbientMotes(): void {
    for (const zone of ZONES) {
      const r = new Phaser.Geom.Rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT);
      this.moteRects.push(r);
      // Rectangle.getRandomPoint 的泛型签名不满足 RandomZoneSource 合约，
      // 用一个直接赋值 x/y 的轻量包装（发射区矩形由 update 同步到摄像机）
      const source = {
        getRandomPoint: (point: Phaser.Types.Math.Vector2Like) => {
          point.x = r.x + Math.random() * r.width;
          point.y = r.y + Math.random() * r.height;
        },
      };
      const e = this.add
        .particles(0, 0, "particle_sm", {
          lifespan: { min: 2200, max: 4200 },
          speedY: { min: -12, max: -34 },
          speedX: { min: -8, max: 8 },
          scale: { start: 0.9, end: 0 },
          alpha: { start: 0, end: 0 },
          quantity: 1,
          frequency: 620,
          tint: zone.particle,
          blendMode: Phaser.BlendModes.ADD,
          emitZone: { type: "random", source },
          emitting: false,
        })
        .setDepth(-5);
      e.setAlpha(0.55);
      e.start();
      this.motes.push(e);
    }
    this.events.on(
      Phaser.Scenes.Events.UPDATE,
      () => {
        const cam = this.cameras.main;
        for (const r of this.moteRects) {
          r.x = cam.scrollX;
          r.y = cam.scrollY;
          r.width = GAME_WIDTH;
          r.height = GAME_HEIGHT;
        }
      },
      this,
    );
  }

  /** 用两个共享 Graphics 批量绘制所有敌人的阴影与血条 */
  private renderEnemyOverlays(): void {
    this.shadowLayer.clear();
    this.barLayer.clear();
    this.shadowLayer.fillStyle(0x000000, 0.32);
    for (const e of this.enemyList) {
      const r = e.shadowRadius;
      this.shadowLayer.fillEllipse(e.x, e.y + (e.isBoss ? 26 : 9), r * 2, r * 0.8);
      if (!e.isBoss && e.hpRatio < 1) {
        const w = 24;
        const x = e.x - w / 2;
        const y = e.y - (e.displayHeight ?? 16) / 2 - 8;
        this.barLayer.fillStyle(0x000000, 0.6).fillRect(x - 1, y - 1, w + 2, 5);
        this.barLayer.fillStyle(0xff4d6d, 1).fillRect(x, y, w * e.hpRatio, 3);
      }
    }
  }

  /**
   * 弹道拖尾：所有活跃投射物的彗尾在共享 Graphics 上一次成型。
   * 三段渐隐（尾→头由暗到亮），加色混合下呈现能量流光效果。
   */
  private renderTrails(): void {
    const g = this.trailGfx;
    g.clear();
    this.projectiles.children.iterate((child) => {
      const p = child as Projectile;
      const t = p.trail;
      if (!p?.active || t.length < 8) return true;
      const n = t.length / 2;
      const seg = (from: number, to: number, width: number, alpha: number) => {
        g.lineStyle(width, p.cfg.color, alpha);
        g.beginPath();
        g.moveTo(t[from * 2], t[from * 2 + 1]);
        for (let i = from + 1; i <= to; i++) g.lineTo(t[i * 2], t[i * 2 + 1]);
        g.strokePath();
      };
      const third = Math.max(1, Math.floor(n / 3));
      const scale = p.cfg.scale ?? 1;
      seg(0, third, 2 * scale, 0.16);
      seg(third, third * 2, 3 * scale, 0.34);
      seg(third * 2, n - 1, 4 * scale, 0.6);
      return true;
    });
  }

  liveEnemies(): Enemy[] {
    return this.enemyList;
  }

  /** 当前难度的成长曲线：在基础曲线之上整体缩放敌人强度与刷怪密度 */
  private curve() {
    const c = enemyCurve(this.elapsed);
    const diff = difficultyOf(this.meta?.difficulty);
    return {
      // 双人：敌人更硬、刷怪更密，两人火力翻倍不等于躺赢
      hpMult: c.hpMult * diff.hpMult * (this.coop ? COOP_ENEMY_HP : 1),
      speedBonus: c.speedBonus,
      damageMult: c.damageMult * diff.dmgMult,
      spawnInterval: Math.max(
        320,
        (c.spawnInterval * diff.spawnMult) / (this.coop ? COOP_SPAWN_MULT : 1),
      ),
      goldMult: diff.goldMult,
    };
  }

  /** 双人：按存活名单注入武器源——谁倒下谁停火，另一方不受牵连 */
  private weaponSources(): WeaponSource[] {
    const list: WeaponSource[] = [];
    if (!this.p1Down) {
      list.push({ key: "p1", player: this.player, state: this.state });
    }
    if (this.p2 && this.p2State && !this.p2Down) {
      list.push({ key: "p2", player: this.p2, state: this.p2State });
    }
    return list;
  }

  nearestEnemy(x: number, y: number, maxDist = Infinity): Enemy | null {
    let best: Enemy | null = null;
    let bd = maxDist;
    for (const e of this.enemyList) {
      const dist = Phaser.Math.Distance.Between(x, y, e.x, e.y);
      if (dist < bd) {
        bd = dist;
        best = e;
      }
    }
    return best;
  }

  fireProjectile(x: number, y: number, angle: number, cfg: ProjectileConfig): void {
    const p = this.projectilePool.obtain();
    p.spawn(x, y, angle, cfg, (proj) => this.projectilePool.release(proj));
  }

  /** 双人：距 (x,y) 最近的存活玩家（敌人索敌与磁吸共用） */
  private nearestAlivePlayer(
    x: number,
    y: number,
  ): { x: number; y: number; who: "p1" | "p2" } {
    const d1 = this.p1Down
      ? Infinity
      : Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y);
    const d2 = this.p2 && !this.p2Down
      ? Phaser.Math.Distance.Between(x, y, this.p2.x, this.p2.y)
      : Infinity;
    return d2 < d1
      ? { x: this.p2!.x, y: this.p2!.y, who: "p2" }
      : { x: this.player.x, y: this.player.y, who: "p1" };
  }

  private nearestAliveWho(): "p1" | "p2" {
    return this.nearestAlivePlayer(
      this.boss?.x ?? this.player.x,
      this.boss?.y ?? this.player.y,
    ).who;
  }

  private nearestAlivePlayerObj(): Player {
    return this.nearestAliveWho() === "p2" && this.p2 ? this.p2 : this.player;
  }

  /** 双人相机：距离拉开切左右分屏，靠近或有人倒下合并为全屏（滞回防抖） */
  private applyCameraLayout(): void {
    if (!this.coop || !this.cam2) return;
    // 有人倒下：立即合并到存活者视口（不参与距离滞回）
    // 全局弹窗期间同样合并：升级卡/暂停/结算必须完整呈现在一个视口里
    const anyoneDown = this.p1Down || this.p2Down;
    let wantSplit = false;
    if (!anyoneDown && !this.modalOverride) {
      const dist = Phaser.Math.Distance.Between(
        this.player.x, this.player.y,
        this.p2?.x ?? this.player.x, this.p2?.y ?? this.player.y,
      );
      wantSplit = this.splitMode
        ? dist >= COOP_MERGE_DIST
        : dist >= COOP_SPLIT_DIST;
    }
    if (wantSplit === this.splitMode) return;
    this.splitMode = wantSplit;
    this.hud.setSplitLayout(wantSplit);
    this.splitLine?.setVisible(wantSplit);
    if (wantSplit) {
      this.cameras.main.setViewport(0, 0, GAME_WIDTH / 2, GAME_HEIGHT);
      this.cam2.setViewport(GAME_WIDTH / 2, 0, GAME_WIDTH / 2, GAME_HEIGHT);
      this.cam2.setVisible(true);
      // 分屏后两侧各自跟人：主相机从中点锚点交还给 P1——锚点只在合并态
      // 更新位置，若不交接，P1 移动时左半屏画面会冻结不动
      this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
      if (this.p2) this.cam2.startFollow(this.p2, true, 0.12, 0.12);
    } else {
      this.cameras.main.setViewport(0, 0, GAME_WIDTH, GAME_HEIGHT);
      this.cam2.setVisible(false);
      // 合并态镜头规则：两人都活着 → 跟随两人中点锚点（保证同屏可见）；
      // 有人倒下 → 存活者接管视口（单人模式一直跟 P1）
      if (this.coopAnchor && !this.p1Down && !this.p2Down) {
        this.cameras.main.startFollow(this.coopAnchor, true, 0.12, 0.12);
      } else {
        const survivor = !this.p1Down ? this.player : this.p2;
        if (survivor) this.cameras.main.startFollow(survivor, true, 0.12, 0.12);
      }
    }
  }

  /** 玩家倒下：隐藏本体与光效、停用碰撞；双人时合并镜头到存活者 */
  private playerDown(who: "p1" | "p2"): void {
    const target = who === "p1" ? this.player : this.p2;
    if (who === "p1") this.p1Down = true;
    else this.p2Down = true;
    if (target) {
      this.setPlayerVisible(target, false);
      this.floaters.info(target.x, target.y - 40,
        who === "p1" ? "P1 倒下！" : "P2 倒下！", "#ff6b66");
      // 倒下即停火：清掉该玩家的武器源与法球，避免残影悬空继续输出
      this.weapons.clearSource(who);
    }
    if (who === "p2") this.floatBars.get("p2")?.bar.setVisible(false);
    if (who === "p1") this.floatBars.get("p1")?.bar.setVisible(false);
    this.fx.burst(target?.x ?? 0, target?.y ?? 0, 0xff4d6d, 24, this.burst);
    this.cameras.main.shake(200, 0.01);
    this.sfx.defeat();
    // 存活者接管全部视口（单人模式自然走到结算）
    if (!this.p1Down || !(!this.p2 || this.p2Down)) this.applyCameraLayout();
    const bothDown = this.p1Down && (!this.p2 || this.p2Down);
    if (bothDown) this.finishRun(false);
  }

  private setPlayerVisible(p: Player | null, v: boolean): void {
    if (!p) return;
    p.setVisible(v);
    const body = p.body as Phaser.Physics.Arcade.Body | null;
    if (body) body.enable = v;
    (p.getData("shadow") as Phaser.GameObjects.Ellipse)?.setVisible(v);
    (p.getData("halo") as Phaser.GameObjects.Image)?.setVisible(v);
    (p.getData("aura") as Phaser.GameObjects.Arc)?.setVisible(v);
  }

  /** 创建一块头顶浮空血条（P1/P2 同款：bg + 主条 + LV 标签） */
  private makeFloatBar(): {
    bar: Phaser.GameObjects.Container;
    fill: Phaser.GameObjects.Rectangle;
    lv: Phaser.GameObjects.Text;
  } {
    const bar = this.add.container(0, 0).setDepth(12);
    const bg = this.add.rectangle(0, 0, 52, 7, 0x05070f, 0.85);
    const fill = this.add.rectangle(-24, 0, 48, 5, 0x46e6a0).setOrigin(0, 0.5);
    const lv = this.add.text(34, 0, "LV 1",
      pixelTextStyle(8, "#cfe6ff")).setOrigin(0.5).setDepth(12);
    bar.add([bg, fill, lv]);
    return { bar, fill, lv };
  }

  /** 每帧同步两块浮空血条：跟随各自玩家、按各自血量与等级刷新；倒下即隐藏 */
  private updateFloatBars(): void {
    for (const [who, b] of this.floatBars) {
      const st = who === "p1" ? this.state : this.p2State;
      const pl = who === "p1" ? this.player : this.p2;
      const down = who === "p1" ? this.p1Down : this.p2Down;
      if (!st || !pl || down) {
        b.bar.setVisible(false);
        continue;
      }
      b.bar.setVisible(true);
      b.bar.setPosition(pl.x, pl.y - 30);
      const ratio = Phaser.Math.Clamp(
        st.stats.hp / Math.max(1, st.stats.maxHp), 0, 1,
      );
      b.fill.width = 48 * ratio;
      b.lv.setPosition(pl.x + 34, pl.y - 30);
      b.lv.setText(`LV ${st.level}`);
    }
  }

  /** 双人第二相机忽略全部屏幕固定 HUD（depth ≥ 44），只渲染世界；
   *  带 p2hud 标记的 P2 专属 HUD（血条面板/小地图）豁免，分屏时要在右半屏显示 */
  private applyCam2HudIgnores(): void {
    if (!this.cam2) return;
    this.children.list.forEach((o) => {
      const anyO = o as unknown as {
        depth: number; getData?: (k: string) => unknown;
      };
      if (anyO.depth >= 44 && !anyO.getData?.("p2hud")) {
        this.cam2!.ignore(o);
      }
    });
  }

  /**
   * 顿帧（hit-stop）：世界以真实时间冻结 ms 毫秒。
   * minGapMs 限频，防止怪群连环暴毙时连成卡顿。
   */
  private hitStop(ms: number, minGapMs = 450): void {
    const now = performance.now();
    if (now - this.lastFreezeAt < minGapMs) return;
    this.lastFreezeAt = now;
    this.freezeUntil = Math.max(this.freezeUntil, now + ms);
  }

  /** 镜头推近冲击：轻微 zoom in 后弹回，与 shake 叠加形成"重拳"镜头语言 */
  private zoomPunch(amount: number, duration = 140): void {
    const now = performance.now();
    if (now - this.lastPunchAt < 300) return;
    if (this.zoomTween?.isActive()) return;
    const cam = this.cameras.main;
    if (cam.zoom > 1.001) return; // 终局演出正在推近，不抢占
    this.lastPunchAt = now;
    this.zoomTween = this.tweens.add({
      targets: cam,
      zoom: { from: 1, to: amount },
      duration: duration / 2,
      yoyo: true,
      ease: "Sine.easeInOut",
      onComplete: () => {
        cam.setZoom(1);
        this.zoomTween = null;
      },
    });
  }

  /** 连杀累积：跨档位弹称号（音效+世界飘字），并同步 HUD 计数 */
  private updateCombo(): void {
    const c = this.combo;
    let tier = -1;
    for (let i = 0; i < COMBO_TIERS.length; i++) {
      if (c >= COMBO_TIERS[i]) tier = i;
    }
    if (tier > this.comboTier) {
      this.comboTier = tier;
      if (tier >= 0) {
        this.sfx.combo(tier);
        this.floaters.info(
          this.player.x,
          this.player.y - 52,
          `${COMBO_NAMES[tier]}！`,
          COMBO_COLORS[tier],
        );
        this.zoomPunch(1.03, 160);
      }
    }
    this.hud.setCombo(c, tier >= 0 ? COMBO_COLORS[tier] : "#ffd66a");
  }

  /** 伤害入口：暴击率/暴伤/埋点按归属玩家各自的成长状态结算 */
  damageEnemy(
    e: Enemy,
    base: number,
    kx: number,
    ky: number,
    who: "p1" | "p2" = "p1",
  ): void {
    if (!e.active) return;
    const src = who === "p2" && this.p2State ? this.p2State : this.state;
    const crit = Math.random() < src.stats.critChance;
    const amount = Math.round(base * (crit ? src.stats.critMult : 1));
    if (crit) src.maxCrit = Math.max(src.maxCrit, amount);
    const died = e.takeHit(amount, kx, ky);
    this.floaters.damage(e.x, e.y, amount, crit);
    this.fx.burst(e.x, e.y, crit ? 0xffd66a : 0xffe9b0, crit ? 10 : 5, this.burst);
    if (crit) this.sfx.crit();
    if (died) {
      // 暴击击杀：金色冲击波 + 短促顿帧 + 镜头微推，"打爆"手感拉满
      if (crit) {
        this.fx.shockwave(e.x, e.y, 0xffd66a);
        this.hitStop(55);
        this.zoomPunch(1.02, 130);
        this.cameras.main.shake(60, 0.002);
      }
      this.killEnemy(e, who);
    }
  }

  private onProjectileHit(p: Projectile, e: Enemy): void {
    if (!p.active || !e.active) return;
    const who = p.cfg.owner ?? "p1";
    const body = p.body as Phaser.Physics.Arcade.Body;
    const angle = Math.atan2(body.velocity.y, body.velocity.x);
    this.damageEnemy(e, p.cfg.damage, Math.cos(angle) * 70, Math.sin(angle) * 70, who);
    if (p.cfg.splashRadius > 0) {
      // 溅射落点视觉锚点：大爆炸半径（雷爆弹/陨星）走新星环，法弹走小光环
      if (p.cfg.splashRadius >= 95) {
        this.fx.novaRing(e.x, e.y, p.cfg.splashRadius * 0.85, p.cfg.color);
        this.sfx.explode();
      } else {
        this.fx.impactRing(e.x, e.y, p.cfg.color);
      }
      for (const other of this.enemyList) {
        if (other === e || !other.active) continue;
        if (
          Phaser.Math.Distance.Between(e.x, e.y, other.x, other.y) <=
          p.cfg.splashRadius
        ) {
          this.damageEnemy(other, p.cfg.damage * p.cfg.splashRatio, 0, 0, who);
        }
      }
    }
    p.tryHit(e.id);
  }

  private onOrbHit(orb: Phaser.GameObjects.Sprite, e: Enemy): void {
    if (!e.active) return;
    const dmg = this.weapons.orbDamage(orb);
    const last = (orb.getData("cd") as Map<number, number>) ?? new Map();
    orb.setData("cd", last);
    const now = this.time.now;
    if ((last.get(e.id) ?? 0) > now) return;
    last.set(e.id, now + 350);
    this.damageEnemy(e, dmg, 30, 30, (orb as Orb).owner);
    // 命中反馈：以法球主题色炸一圈小光环，强化"圣环碾压"的触感
    this.fx.impactRing(e.x, e.y, (orb as Orb).color);
  }

  private onPlayerHit(e: Enemy, who: "p1" | "p2" = "p1"): void {
    this.damagePlayer(e.contactDamage, who);
  }

  /** 玩家受伤统一入口：接触伤害与 Boss 技能伤害都走这里，共用无敌帧与死亡判定；
   *  双人时护甲减免、血池、受击埋点全部按归属玩家各自结算 */
  private damagePlayer(amount: number, who: "p1" | "p2" = "p1"): void {
    const target = who === "p1" ? this.player : this.p2;
    if (!target || (who === "p1" ? this.p1Down : this.p2Down)) return;
    const src = who === "p2" && this.p2State ? this.p2State : this.state;
    const real = target.takeDamage(amount, src.stats.armor);
    if (real <= 0) return;
    src.stats.hp = Math.max(0, src.stats.hp - real);
    src.hitsTaken += 1;
    this.sfx.hurt();
    this.hitStop(40, 200);
    this.cameras.main.shake(130, 0.008);
    this.fx.burst(target.x, target.y, 0xff4d6d, 10, this.burst);
    this.pushHud();
    if (src.stats.hp <= 0) {
      this.playerDown(who);
    }
  }

  /** Boss 召唤：在 Boss 周围生成当前进度的普通怪，受最大敌人数限制 */
  private spawnMinions(count: number): void {
    if (!this.boss || this.enemies.getLength() >= MAX_ENEMIES) return;
    const curve = this.curve();
    for (let i = 0; i < count; i++) {
      if (this.enemies.getLength() >= MAX_ENEMIES) break;
      const a = (i / count) * Math.PI * 2 + Math.random();
      const x = Phaser.Math.Clamp(this.boss.x + Math.cos(a) * 70, 24, WORLD_WIDTH - 24);
      const y = Phaser.Math.Clamp(this.boss.y + Math.sin(a) * 70, 24, WORLD_HEIGHT - 24);
      const enemy = new Enemy(
        this,
        x,
        y,
        pickEnemyKind(this.elapsed),
        curve.hpMult,
        curve.speedBonus,
        curve.damageMult,
      );
      this.enemies.add(enemy);
    }
    this.floaters.info(this.boss.x, this.boss.y - 40, "召唤！", "#ff8fb0");
  }

  private onPickup(k: Pickup, who: "p1" | "p2" = "p1"): void {
    if (!k.active) return;
    const { x, y, kind, value } = k;
    this.pickupPool.release(k);
    if (kind === "gem") {
      // 吸宝石高峰时限频播放，避免音效糊成一团
      if (this.time.now - this.lastGemSfx > 70) {
        this.lastGemSfx = this.time.now;
        this.sfx.pickup();
      }
      this.fx.pickupSpark(x, y, value >= 8 ? 0xc86bff : value >= 4 ? 0x3cc8e8 : 0x46e6a0);
      // XP 归属磁吸玩家：各自升级各自的
      const ownerState = who === "p2" && this.p2State ? this.p2State : this.state;
      ownerState.gemsCollected += 1;
      const ups = ownerState.grantXp(value);
      if (ups > 0) this.queueLevelUp(ups, who);
    } else if (kind === "gold") {
      this.sfx.coin();
      this.sharedGold += value;
      this.floaters.info(x, y, `+${value}`, PALETTE.gold);
    } else {
      // 血球按磁吸归属回血：双人时谁吸到归谁，回血上限也按各自的 maxHp
      const isP1 = who === "p1" || !this.coop;
      const src = isP1 || !this.p2State ? this.state : this.p2State;
      const heal = Math.min(value, src.stats.maxHp - src.stats.hp);
      src.stats.hp += heal;
      // 满血时静默吃掉血球，不显示 +0 误导玩家
      if (heal > 0) {
        this.sfx.heal();
        this.floaters.info(x, y, `+${heal}`, "#ff8fab");
      }
    }
    this.pushHud();
  }

  private queueLevelUp(times: number, who: "p1" | "p2" = "p1"): void {
    this.pendingBy.set(who, (this.pendingBy.get(who) ?? 0) + times);
    this.pendingLevelUps += times;
    if (!this.paused) this.openNextLevelUp();
  }

  private togglePause(): void {
    if (this.ended || this.paused) return;
    if (this.menuPaused) {
      this.menuPaused = false;
      this.modalOverride = false;
      this.applyCameraLayout();
      this.physics.resume();
      this.hud.closePauseOverlay();
      return;
    }
    this.menuPaused = true;
    this.modalOverride = true;
    this.applyCameraLayout();
    this.physics.pause();
    this.hud.showPause(
      () => {
        this.menuPaused = false;
        this.physics.resume();
      },
      () => {
        this.sfx.stopBgm();
        this.cameras.main.fadeOut(280, 5, 8, 18);
        this.cameras.main.once("camerafadeoutcomplete", () =>
          this.scene.start("MenuScene"),
        );
      },
      () => {
        this.sfx.setMuted(!this.sfx.muted);
        return this.sfx.muted;
      },
    );
    this.applyCam2HudIgnores();
  }

  /** 弹出下一位有待升级玩家的三选一：P1 优先，双人各自独立成长。
   *  双人用局部卡（显示在归属玩家的半屏、游戏不暂停、超时自动选）；
   *  单人保持全屏卡 + 暂停的原节奏。 */
  private openNextLevelUp(): void {
    if (this.pendingLevelUps <= 0 || this.ended) return;
    // 双人局部卡期间战斗继续，可能有新升级入队：已有卡在场时先不开新卡，
    // 等当前卡选完（applyChoice 会排队弹出下一张）
    if (this.coop && this.hud.hasOverlay()) return;
    // 找出首个有 pending 的存活玩家（P1 优先；倒地玩家的升级作废）
    const p1Pending = this.p1Down ? 0 : this.pendingBy.get("p1") ?? 0;
    const p2Pending = this.p2Down || !this.p2State ? 0 : this.pendingBy.get("p2") ?? 0;
    let who: "p1" | "p2" = p1Pending > 0 ? "p1" : p2Pending > 0 ? "p2" : "p1";
    if ((who === "p1" ? p1Pending : p2Pending) <= 0) {
      this.pendingLevelUps = 0;
      this.pendingBy.clear();
      return;
    }
    const owner = who === "p1" ? this.state : this.p2State;
    if (!owner) {
      this.pendingBy.set("p2", 0);
      this.pendingLevelUps = 0;
      return;
    }
    const choices = owner.rollChoices(3);
    if (choices.length === 0) {
      // 该玩家卡池已空（全满）：只清它自己的队列。
      // 此前误减"另一位玩家的待升级数"，会吞掉对方的升级卡——
      // 表现就是一方全满后，另一方从此再也弹不出升级卡。
      this.pendingLevelUps =
        Math.max(0, this.pendingLevelUps - (this.pendingBy.get(who) ?? 0));
      this.pendingBy.set(who, 0);
      this.openNextLevelUp();
      return;
    }
    const origin = who === "p1" ? this.player : this.p2 ?? this.player;
    this.lastChoiceIds = choices.map((c) => c.id);
    const local = this.coop;
    if (!local) {
      this.paused = true;
      this.modalOverride = true;
      this.applyCameraLayout();
      this.physics.pause();
    }
    this.sfx.levelUp();
    this.fx.levelUpBurst(origin.x, origin.y);
    this.hud.showLevelUp(
      choices,
      (c) => this.applyChoice(c, who),
      who,
      local,
      LOCAL_AUTO_PICK_MS,
    );
    this.applyCam2HudIgnores();
    if (local) {
      const autoPick = (): void => {
        if (this.ended) return;
        // ESC 暂停期间冻结倒计时，恢复后再续
        if (this.menuPaused) {
          this.time.delayedCall(500, autoPick);
          return;
        }
        this.localAutoPick = null;
        const random = choices[Phaser.Math.Between(0, choices.length - 1)];
        this.applyChoice(random, who);
      };
      this.localAutoPick = this.time.delayedCall(LOCAL_AUTO_PICK_MS, autoPick);
    }
    this.pushHud();
  }

  private applyChoice(c: UpgradeChoice, who: "p1" | "p2" = "p1"): void {
    const wasEvo = c.kind === "evolve";
    const anchor = who === "p1" ? this.player : this.p2 ?? this.player;
    this.localAutoPick?.remove();
    this.localAutoPick = null;
    c.apply();
    if (wasEvo) {
      // 进化高光时刻：金色闪屏 + 定格 + 金柱冲击环 + 玩家头顶报出进化名
      this.sfx.evolve();
      this.fx.screenFlash(0xffd66a, 0.26, 360);
      this.fx.levelUpBurst(anchor.x, anchor.y);
      this.fx.shockwave(anchor.x, anchor.y, 0xffd66a);
      this.hitStop(150, 0);
      this.zoomPunch(1.045, 320);
      const evoName = EVOLUTIONS[c.id.slice("evo_".length)]?.name;
      if (evoName) {
        this.floaters.info(anchor.x, anchor.y - 46, `${evoName}！`, "#ffd66a");
      }
    } else {
      this.sfx.uiClick();
    }
    this.pendingBy.set(who, Math.max(0, (this.pendingBy.get(who) ?? 0) - 1));
    this.pendingLevelUps -= 1;
    this.paused = false;
    this.modalOverride = false;
    this.applyCameraLayout();
    // ESC 暂停期间也能选局部卡（键位仍监听），此时不能误恢复物理
    if (!this.menuPaused) this.physics.resume();
    this.pushHud();
    if (this.pendingLevelUps > 0) {
      this.time.delayedCall(120, () => this.openNextLevelUp());
    }
  }

  private updateSpawner(deltaMs: number): void {
    if (this.enemies.getLength() >= MAX_ENEMIES) return;
    this.spawnAcc += deltaMs;
    const curve = this.curve();
    const interval = this.stressMode
      ? Math.min(curve.spawnInterval, 120)
      : curve.spawnInterval;
    if (this.spawnAcc < interval) return;
    this.spawnAcc = 0;
    const kind = pickEnemyKind(this.elapsed);
    const { x, y } = this.edgePosition();
    const enemy = new Enemy(
      this,
      x,
      y,
      kind,
      curve.hpMult,
      curve.speedBonus,
      curve.damageMult,
    );
    this.enemies.add(enemy);
  }

  private checkBossSpawn(): void {
    const idx = BOSS_TIMES.findIndex(
      (t, i) => this.elapsed >= t && i > this.bossIndex,
    );
    if (idx === -1 || (this.boss && this.boss.active)) return;
    this.bossIndex = idx;
    this.sfx.bossRoar();
    const curve = this.curve();
    const { x, y } = this.edgePosition();
    const boss = new Enemy(
      this,
      x,
      y,
      "boss",
      curve.hpMult,
      0,
      curve.damageMult,
      idx,
    );
    this.enemies.add(boss);
    this.boss = boss;
    this.cameras.main.flash(400, 120, 60, 160);
    this.cameras.main.shake(300, 0.012);
    this.hitStop(120, 0);
    this.zoomPunch(1.04, 300);
    this.hud.showBossBanner(boss.displayName);
    this.applyCam2HudIgnores();
    // 飘字是世界空间对象，屏幕居中提示要换算成摄像机中心的世界坐标
    const cam = this.cameras.main;
    this.floaters.info(
      cam.scrollX + cam.width / 2,
      cam.scrollY + 170,
      boss.displayName + " 降临！",
      "#ff5a8a",
    );
  }

  private edgePosition(): { x: number; y: number } {
    // 大世界刷怪：以存活玩家为中心、视野外圈的环带上随机方位，
    // 保证怪物从屏幕边缘涌入，且每一波方向与落点都不同；
    // 双人时随机选一名存活玩家作中心，避免 P2 分屏后身后永远无怪
    let cx = this.player.x;
    let cy = this.player.y;
    if (
      this.coop && this.p2 && !this.p2Down && !this.p1Down && Math.random() < 0.5
    ) {
      cx = this.p2.x;
      cy = this.p2.y;
    }
    const angle = Math.random() * Math.PI * 2;
    const radius =
      Math.hypot(GAME_WIDTH, GAME_HEIGHT) / 2 + 60 + Math.random() * 240;
    return {
      x: Phaser.Math.Clamp(cx + Math.cos(angle) * radius, 30, WORLD_WIDTH - 30),
      y: Phaser.Math.Clamp(cy + Math.sin(angle) * radius, 30, WORLD_HEIGHT - 30),
    };
  }

  /** 裂隙喷怪 / 召唤物入口：在指定世界坐标生成一只随时间成长的普通敌人 */
  spawnEnemyAt(x: number, y: number): void {
    if (this.enemies.getLength() >= MAX_ENEMIES) return;
    const curve = this.curve();
    const enemy = new Enemy(
      this,
      Phaser.Math.Clamp(x, 24, WORLD_WIDTH - 24),
      Phaser.Math.Clamp(y, 24, WORLD_HEIGHT - 24),
      pickEnemyKind(this.elapsed),
      curve.hpMult,
      curve.speedBonus,
      curve.damageMult,
    );
    this.enemies.add(enemy);
  }

  /** 敌人撞上固体：Boss 冲锋中撞石柱 → 中断冲锋并眩晕，产生明确战术反制 */
  private onEnemySolid(e: Enemy, solid: unknown): void {
    if (!e.isBoss || !e.isCharging) return;
    const img = solid as Phaser.GameObjects.Image;
    if (!this.textureKeyIs(img, "prop_pillar")) return;
    e.applyStun(2600);
    e.clearTint();
    this.cameras.main.shake(220, 0.01);
    this.floaters.info(e.x, e.y - 40, "眩 晕", "#7fd8ff");
    this.fx.burst(e.x, e.y, 0x7fd8ff, 18, this.burst);
  }

  private textureKeyIs(img: Phaser.GameObjects.Image, key: string): boolean {
    return !!img && img.texture?.key === key;
  }

  private killEnemy(e: Enemy, who: "p1" | "p2" = "p1"): void {
    this.state.kills += 1;
    // 嗜血獠牙：击杀吸血按击杀归属玩家的成长状态回各自的血
    const src = who === "p2" && this.p2State ? this.p2State : this.state;
    const leech = src.stats.leech;
    if (leech > 0 && src.stats.hp > 0) {
      const s = src.stats;
      s.hp = Math.min(s.maxHp, s.hp + leech);
    }
    // 连杀累积：2 秒窗口内连续击杀刷新计数
    if (this.time.now - this.lastKillAt <= COMBO_WINDOW_MS) this.combo += 1;
    else this.combo = 1;
    this.lastKillAt = this.time.now;
    this.updateCombo();
    this.fx.burst(e.x, e.y, e.isBoss ? 0xff5a8a : 0xd8433c, e.isBoss ? 50 : 20, this.burst);
    // 大型敌人（蛮兽/Boss）死亡带冲击波光环，"打爆"反馈拉满
    if (e.kind === "brute") {
      this.fx.shockwave(e.x, e.y, 0xffb080);
      this.cameras.main.shake(90, 0.004);
    }
    this.sfx.kill();
    this.cameras.main.shake(e.isBoss ? 260 : 50, e.isBoss ? 0.015 : 0.0025);

    if (e.isBoss) {
      // Boss 击杀定格：白闪 + 长顿帧 + 金色冲击环 + 镜头推近，击杀瞬间的仪式感
      this.fx.screenFlash(0xfff2d0, 0.3, 340);
      this.hitStop(180, 0);
      this.zoomPunch(1.05, 320);
      this.fx.shockwave(e.x, e.y, 0xffd66a);
      // Boss 掉落：10 颗中宝石（60 经验）+ 大额金币 + 血球
      for (let i = 0; i < 10; i++) this.dropPickup(e.x, e.y, "gem", 6);
      this.dropPickup(e.x, e.y, "gold", Math.round(60 * this.curve().goldMult));
      this.dropPickup(e.x, e.y, "hp", 40);
      this.bossSkills.clear();
      this.boss = null;
      if (this.bossIndex >= BOSS_TIMES.length - 1) {
        this.finalBlow(e);
        return;
      }
    } else {
      this.dropPickup(e.x, e.y, "gem", e.xpValue);
      if (Math.random() < 0.12) {
        this.dropPickup(e.x, e.y, "gold",
          Math.max(1, Math.round(Phaser.Math.Between(2, 6) * this.curve().goldMult)));
      }
      if (Math.random() < 0.02) this.dropPickup(e.x, e.y, "hp", 20);
    }
    e.destroy();
    this.pushHud();
  }

  /** 终阶魔像倒下：定格 + 推近 + 白闪，胜利瞬间要有"封印成功"的仪式感 */
  private finalBlow(e: Enemy): void {
    this.paused = true;
    this.physics.pause();
    this.cameras.main.flash(300, 220, 200, 255);
    this.cameras.main.zoomTo(1.16, 420, "Sine.easeOut");
    this.fx.burst(e.x, e.y, 0xffd66a, 60, this.burst);
    this.fx.levelUpBurst(e.x, e.y);
    e.destroy();
    this.time.delayedCall(520, () => {
      this.paused = false;
      this.cameras.main.zoomTo(1, 200);
      this.finishRun(true);
    });
  }

  private dropPickup(x: number, y: number, kind: PickupKind, value: number): void {
    const k = this.pickupPool.obtain();
    k.spawn(
      x + Phaser.Math.Between(-10, 10),
      y + Phaser.Math.Between(-10, 10),
      kind,
      value,
    );
  }

  private async finishRun(victory: boolean): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    this.paused = false;
    this.modalOverride = true;
    this.applyCameraLayout();
    this.physics.pause();
    // 结算前关闭所有模态（升级卡/暂停），避免与结算屏双层叠加
    this.hud.closeAllPanels();
    this.sfx.stopBgm();
    if (victory) this.sfx.victory();
    else this.sfx.defeat();

    const meta = this.meta;
    meta.gold += this.sharedGold;
    meta.runs += 1;
    if (victory) meta.victories += 1;
    meta.bestTime = Math.max(meta.bestTime, Math.floor(this.elapsed));
    meta.bestKills = Math.max(meta.bestKills, this.state.kills);
    await saveMeta(meta);
    this.registry.set("meta", meta);

    this.hud.showResult(
      {
        victory,
        time: this.elapsed,
        level: this.state.level,
        kills: this.state.kills,
        gold: this.sharedGold,
        gems: this.state.gemsCollected +
          (this.p2State?.gemsCollected ?? 0),
        maxCrit: Math.max(this.state.maxCrit, this.p2State?.maxCrit ?? 0),
        evolutions: this.state.evolvedCount +
          (this.p2State?.evolvedCount ?? 0),
        hitsTaken: this.state.hitsTaken +
          (this.p2State?.hitsTaken ?? 0),
        difficulty: this.meta?.difficulty ?? "normal",
        rating: this.computeRating(victory),
        coop: this.p2State
          ? { p1Level: this.state.level, p2Level: this.p2State.level }
          : null,
      },
      () => {
        // 返回主菜单：淡出过渡，避免硬切
        this.cameras.main.fadeOut(280, 5, 8, 18);
        this.cameras.main.once("camerafadeoutcomplete", () =>
          this.scene.start("MenuScene"),
        );
      },
    );
    this.applyCam2HudIgnores();
  }

  /** 综合胜利与否、击杀、进化、受击给出 S/A/B/C/D 局内评级 */
  private computeRating(victory: boolean): "S" | "A" | "B" | "C" | "D" {
    if (!victory) {
      if (this.state.kills >= 200) return "C";
      return "D";
    }
    let score = 0;
    score += Math.min(3, Math.floor(this.state.kills / 150)); // 击杀 0~3
    score += Math.min(2, this.state.evolvedCount); // 进化 0~2
    if (this.state.hitsTaken <= 8) score += 2;
    else if (this.state.hitsTaken <= 20) score += 1;
    if (this.state.level >= 25) score += 1;
    if (score >= 7) return "S";
    if (score >= 5) return "A";
    if (score >= 3) return "B";
    return "C";
  }

  get bossSnapshot(): { ratio: number; name: string } | null {
    if (!this.boss || !this.boss.active) return null;
    return {
      ratio: Math.max(0, this.boss.hp / this.boss.maxHp),
      name: this.boss.displayName,
    };
  }

  private pushHud(): void {
    const s = this.state;
    const snapshot: HudSnapshot = {
      hp: s.stats.hp,
      maxHp: s.stats.maxHp,
      xp: s.xp,
      xpNext: s.xpNext,
      level: s.level,
      elapsedSec: this.elapsed,
      kills: s.kills,
      gold: this.sharedGold,
      weapons: [...s.weapons.values()].map((w) => ({
        id: w.id,
        level: w.level,
        maxed: w.evolved ? w.level >= EVO_MAX_LEVEL : w.level >= 8,
      })),
      passives: [...s.passives.values()].map((p) => ({
        id: p.id,
        level: p.level,
      })),
      bossHp: this.bossSnapshot,
      // 双人：P2 状态镜像进 HUD（血条/经验/技能栏与 P1 同款）；单人或倒下为 null
      p2: this.p2State && !this.p2Down
        ? {
            hp: this.p2State.stats.hp,
            maxHp: this.p2State.stats.maxHp,
            level: this.p2State.level,
            xp: this.p2State.xp,
            xpNext: this.p2State.xpNext,
            weapons: [...this.p2State.weapons.values()].map((w) => ({
              id: w.id,
              level: w.level,
              maxed: w.evolved ? w.level >= EVO_MAX_LEVEL : w.level >= 8,
            })),
            passives: [...this.p2State.passives.values()].map((p) => ({
              id: p.id,
              level: p.level,
            })),
          }
        : null,
    };
    window.__hud = snapshot;
    if (import.meta.env.DEV) this.writeDiag();
    this.hud.updateHud(snapshot);
  }

  /** DEV 诊断快照：暂停早退期间也会被 update 调用，保证 __diag 不陈旧 */
  private writeDiag(): void {
    window.__diag = {
      enemies: this.enemies.getLength(),
      projectiles: this.projectilePool.activeCount,
      pickups: this.pickupPool.activeCount,
      // 玩家视角的暂停：升级卡（paused）与 ESC 菜单（menuPaused）都算
      paused: this.paused || this.menuPaused,
      ended: this.ended,
      overlay: this.hud.hasOverlay(),
    };
  }
}
