"use client";

import Image from "next/image";
import { useState } from "react";

type Props = { src: string | null; handle: string; size?: number };

export default function Avatar({ src, handle, size = 36 }: Props) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className="avatar" aria-hidden="true" style={{ width: size, height: size }}>
      {src && src !== failed ? (
        <Image
          src={src}
          alt=""
          width={size}
          height={size}
          referrerPolicy="no-referrer"
          unoptimized
          onError={() => setFailed(src)}
        />
      ) : (
        handle[0]?.toUpperCase()
      )}
    </span>
  );
}
