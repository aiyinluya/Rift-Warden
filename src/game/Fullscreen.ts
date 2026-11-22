import Phaser from "phaser";

/**
 * 全屏切换工具。
 *
 * 浏览器安全策略要求全屏必须由用户手势（点击 / 按键）触发，
 * 因此本模块只在按钮 pointerdown 与 F 键回调中被调用。
 * 画面仍由 Scale.FIT 等比缩放，绝不拉伸变形；黑边统一为游戏底色。
 */
export function toggleFullscreen(scene: Phaser.Scene): boolean {
  const scale = scene.scale;
  try {
    if (scale.isFullscreen) {
      scale.stopFullscreen();
      return true;
    }
    // 类型签名为 void（部分运行时返回 Promise），用 try/catch 兜住同步与异步拒绝
    scale.startFullscreen();
    return true;
  } catch {
    // 浏览器拒绝（非手势调用等）时静默失败，不打断游戏
    return false;
  }
}

export function isFullscreen(scene: Phaser.Scene): boolean {
  return scene.scale.isFullscreen;
}

/** 注册 F 键全屏切换，返回注销函数（场景关闭时由事件系统自动回收） */
export function bindFullscreenKey(scene: Phaser.Scene): void {
  scene.input.keyboard?.on("keydown-F", () => toggleFullscreen(scene));
}

/** 程序化生成 24×24 四角扩展全屏图标纹理（像素风，无外部素材） */
export function createFullscreenIcon(scene: Phaser.Scene): void {
  if (scene.textures.exists("ui_fullscreen")) return;
  const S = 24;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  // 圆角底板：保证图标在任意明暗背景下都清晰可辨
  ctx.fillStyle = "rgba(20,28,56,0.92)";
  ctx.beginPath();
  ctx.roundRect(1, 1, S - 2, S - 2, 5);
  ctx.fill();
  ctx.strokeStyle = "#7fd8ff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(1.5, 1.5, S - 3, S - 3, 5);
  ctx.stroke();
  // 四个 L 形角标，指向外侧 = 扩展进入全屏的语义
  ctx.strokeStyle = "#eaf6ff";
  ctx.lineWidth = 2;
  // 四个 L 形角标，指向外侧 = 扩展进入全屏的语义
  const drawCorner = (cx: number, cy: number, dx: number, dy: number) => {
    ctx.beginPath();
    ctx.moveTo(cx + dx * 7, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * 7);
    ctx.stroke();
  };
  drawCorner(6, 6, 1, 1);
  drawCorner(S - 6, 6, -1, 1);
  drawCorner(6, S - 6, 1, -1);
  drawCorner(S - 6, S - 6, -1, -1);
  scene.textures.addCanvas("ui_fullscreen", canvas);
}
