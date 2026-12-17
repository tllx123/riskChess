import { useEffect, useState } from 'react';

interface PlayerAvatarProps {
  avatarEmoji?: string | null;
  avatarImage?: string | null;
  alt?: string;
  className?: string;
  emojiClassName?: string;
}

/**
 * 统一玩家头像渲染组件：优先展示上传的静态图片头像，未上传或加载失败则自动回退 Emoji。
 */
export function PlayerAvatar({
  avatarEmoji,
  avatarImage,
  alt = '玩家头像',
  className = '',
  emojiClassName = '',
}: PlayerAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarImage]);

  const showImg = Boolean(avatarImage && !imgFailed);

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full select-none ${className}`}
    >
      {showImg ? (
        <img
          src={avatarImage!}
          alt={alt}
          draggable={false}
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span className={emojiClassName}>{avatarEmoji || '🧭'}</span>
      )}
    </span>
  );
}
