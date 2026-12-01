import { useEffect, useRef, useState } from "react";

import { api } from "../lib/api";
import { IconCamera, IconClose, IconImage, IconSend, IconStop } from "./Icons";

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.readAsDataURL(file);
  });
}

interface Props {
  onSend: (text: string, imageId: string | null, preview?: string) => void;
  running: boolean;
  onStop: () => void;
  disabled?: boolean;
  maxChars: number;
  maxImageMb: number;
}

/** The desktop composer, extended with picture questions. */
export function Composer({ onSend, running, onStop, disabled, maxChars, maxImageMb }: Props) {
  const [text, setText] = useState("");
  const [image, setImage] = useState<{ id: string; preview: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const node = editor.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 220)}px`;
  }, [text]);

  async function attach(file: File | undefined) {
    if (!file) return;
    setError("");
    if (!file.type.startsWith("image/")) {
      setError("只支持图片文件（JPG / PNG / WebP / GIF）");
      return;
    }
    if (file.size > maxImageMb * 1024 * 1024) {
      setError(`图片不能超过 ${maxImageMb} MB`);
      return;
    }
    setUploading(true);
    try {
      const out = await api.upload(file);
      const preview = await fileToDataUrl(file);
      setImage({ id: out.image_id, preview });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "图片上传失败");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
      if (cameraInput.current) cameraInput.current.value = "";
    }
  }

  function submit() {
    if (running || disabled || uploading) return;
    const value = text.trim();
    if (!value && !image) return;
    onSend(value, image?.id ?? null, image?.preview);
    setText("");
    setImage(null);
  }

  const blocked = disabled || uploading || (!text.trim() && !image);

  return (
    <div className="composer-wrap">
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="composer-stack">
          {image && (
            <div className="attach">
              <img src={image.preview} alt="待发送的图片" />
              <button
                type="button"
                aria-label="移除图片"
                onClick={() => setImage(null)}
              >
                <IconClose size={13} />
              </button>
              <span>图片仅用于本次提问，随会话 7 天后删除</span>
            </div>
          )}
          <textarea
            ref={editor}
            rows={2}
            value={text}
            maxLength={maxChars}
            disabled={disabled}
            placeholder={disabled ? "登录后即可提问" : "向知识库提问，Enter 发送，Shift+Enter 换行"}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              submit();
            }}
          />
        </div>

        <div className="composer-tools">
          <label title="上传图片">
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              hidden
              disabled={disabled || uploading}
              onChange={(event) => void attach(event.target.files?.[0])}
            />
            <IconImage />
          </label>
          <label title="拍照提问">
            <input
              ref={cameraInput}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              disabled={disabled || uploading}
              onChange={(event) => void attach(event.target.files?.[0])}
            />
            <IconCamera />
          </label>
          {running ? (
            <button type="button" className="send stop" onClick={onStop} aria-label="停止">
              <IconStop />
            </button>
          ) : (
            <button type="submit" className="send" disabled={blocked} aria-label="发送">
              <IconSend />
            </button>
          )}
        </div>
      </form>
      {(error || (!disabled && text.length > 0)) && (
        <div className="hint" style={error ? { color: "var(--danger)" } : undefined}>
          {error || `${text.length}/${maxChars}`}
        </div>
      )}
      <div className="hint">回答基于真实检索结果；引用胶囊可回看原文片段与 DOI。会话保留 7 天。</div>
    </div>
  );
}
