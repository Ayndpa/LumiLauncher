/**
 * Minecraft LWJGL 键名（`options.txt` 的 `key.keyboard.*` / `key.mouse.*`）与浏览器按键事件的唯一映射源。
 * 供「设置同步编辑器」与「实验室按键冲突雷达」共用。
 */

interface BiLabel {
  zh: string;
  en: string;
}

const SPECIAL_KEY_LABELS: Record<string, BiLabel> = {
  "key.keyboard.unknown": { zh: "未绑定", en: "Unbound" },
  "key.keyboard.space": { zh: "空格", en: "Space" },
  "key.keyboard.left.shift": { zh: "左 Shift", en: "Left Shift" },
  "key.keyboard.right.shift": { zh: "右 Shift", en: "Right Shift" },
  "key.keyboard.left.control": { zh: "左 Ctrl", en: "Left Ctrl" },
  "key.keyboard.right.control": { zh: "右 Ctrl", en: "Right Ctrl" },
  "key.keyboard.left.alt": { zh: "左 Alt", en: "Left Alt" },
  "key.keyboard.right.alt": { zh: "右 Alt", en: "Right Alt" },
  "key.keyboard.tab": { zh: "Tab", en: "Tab" },
  "key.keyboard.caps.lock": { zh: "Caps Lock", en: "Caps Lock" },
  "key.keyboard.enter": { zh: "Enter", en: "Enter" },
  "key.keyboard.backspace": { zh: "退格", en: "Backspace" },
  "key.keyboard.delete": { zh: "Delete", en: "Delete" },
  "key.keyboard.insert": { zh: "Insert", en: "Insert" },
  "key.keyboard.home": { zh: "Home", en: "Home" },
  "key.keyboard.end": { zh: "End", en: "End" },
  "key.keyboard.page.up": { zh: "Page Up", en: "Page Up" },
  "key.keyboard.page.down": { zh: "Page Down", en: "Page Down" },
  "key.keyboard.up": { zh: "↑", en: "Up" },
  "key.keyboard.down": { zh: "↓", en: "Down" },
  "key.keyboard.left": { zh: "←", en: "Left" },
  "key.keyboard.right": { zh: "→", en: "Right" },
  "key.keyboard.grave.accent": { zh: "` / ~", en: "`" },
  "key.keyboard.minus": { zh: "-", en: "-" },
  "key.keyboard.equal": { zh: "=", en: "=" },
  "key.keyboard.left.bracket": { zh: "[", en: "[" },
  "key.keyboard.right.bracket": { zh: "]", en: "]" },
  "key.keyboard.backslash": { zh: "\\", en: "\\" },
  "key.keyboard.semicolon": { zh: ";", en: ";" },
  "key.keyboard.apostrophe": { zh: "'", en: "'" },
  "key.keyboard.comma": { zh: ",", en: "," },
  "key.keyboard.period": { zh: ".", en: "." },
  "key.keyboard.slash": { zh: "/", en: "/" },
  "key.mouse.left": { zh: "鼠标左键", en: "Left Click" },
  "key.mouse.right": { zh: "鼠标右键", en: "Right Click" },
  "key.mouse.middle": { zh: "鼠标中键", en: "Middle Click" },
  "key.mouse.4": { zh: "鼠标侧键 4", en: "Mouse 4" },
  "key.mouse.5": { zh: "鼠标侧键 5", en: "Mouse 5" },
};

const DOM_CODE_TO_MC: Record<string, string> = {
  Space: "key.keyboard.space",
  ShiftLeft: "key.keyboard.left.shift",
  ShiftRight: "key.keyboard.right.shift",
  ControlLeft: "key.keyboard.left.control",
  ControlRight: "key.keyboard.right.control",
  AltLeft: "key.keyboard.left.alt",
  AltRight: "key.keyboard.right.alt",
  Tab: "key.keyboard.tab",
  CapsLock: "key.keyboard.caps.lock",
  Enter: "key.keyboard.enter",
  Backspace: "key.keyboard.backspace",
  Delete: "key.keyboard.delete",
  Insert: "key.keyboard.insert",
  Home: "key.keyboard.home",
  End: "key.keyboard.end",
  PageUp: "key.keyboard.page.up",
  PageDown: "key.keyboard.page.down",
  ArrowUp: "key.keyboard.up",
  ArrowDown: "key.keyboard.down",
  ArrowLeft: "key.keyboard.left",
  ArrowRight: "key.keyboard.right",
  Backquote: "key.keyboard.grave.accent",
  Minus: "key.keyboard.minus",
  Equal: "key.keyboard.equal",
  BracketLeft: "key.keyboard.left.bracket",
  BracketRight: "key.keyboard.right.bracket",
  Backslash: "key.keyboard.backslash",
  Semicolon: "key.keyboard.semicolon",
  Quote: "key.keyboard.apostrophe",
  Comma: "key.keyboard.comma",
  Period: "key.keyboard.period",
  Slash: "key.keyboard.slash",
};

/** 将 Minecraft LWJGL 键名翻译成玩家一眼看懂的键帽文本。 */
export function formatMcKey(raw: string | undefined, isZh: boolean): string {
  if (!raw || raw === "key.keyboard.unknown") {
    return isZh ? "未绑定" : "Unbound";
  }
  const hit = SPECIAL_KEY_LABELS[raw];
  if (hit) return isZh ? hit.zh : hit.en;
  if (raw.startsWith("key.keyboard.keypad.")) {
    const tail = raw.slice("key.keyboard.keypad.".length).toUpperCase();
    return isZh ? `小键盘 ${tail}` : `Num ${tail}`;
  }
  if (raw.startsWith("key.keyboard.")) {
    return raw.slice("key.keyboard.".length).toUpperCase();
  }
  if (raw.startsWith("key.mouse.")) {
    const num = raw.slice("key.mouse.".length);
    return isZh ? `鼠标键 ${num}` : `Mouse ${num}`;
  }
  return raw;
}

/** 将浏览器 KeyboardEvent.code 转换为 Minecraft LWJGL 键名。 */
export function domKeyCodeToMcKey(code: string): string | null {
  if (code in DOM_CODE_TO_MC) return DOM_CODE_TO_MC[code] ?? null;
  if (/^Key[A-Z]$/.test(code)) {
    return `key.keyboard.${code.slice(3).toLowerCase()}`;
  }
  if (/^Digit[0-9]$/.test(code)) {
    return `key.keyboard.${code.slice(5)}`;
  }
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) {
    return `key.keyboard.${code.toLowerCase()}`;
  }
  if (/^Numpad[0-9]$/.test(code)) {
    return `key.keyboard.keypad.${code.slice(6)}`;
  }
  return null;
}

/** 将鼠标按钮编号转换为 Minecraft LWJGL 键名。 */
export function domMouseButtonToMcKey(button: number): string | null {
  if (button === 0) return "key.mouse.left";
  if (button === 1) return "key.mouse.middle";
  if (button === 2) return "key.mouse.right";
  if (button === 3) return "key.mouse.4";
  if (button === 4) return "key.mouse.5";
  return null;
}
