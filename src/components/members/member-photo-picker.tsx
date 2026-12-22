"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { MemberAvatar } from "@/components/members/member-status-badge";
import { Button } from "@/components/ui/button";
import { prepareImageForUpload } from "@/lib/image-upload-client";

interface MemberPhotoPickerProps {
  fullName: string;
  photoUrl?: string;
  file: File | null;
  onFileChange: (file: File | null) => void;
  onRemove: () => void;
}

export function MemberPhotoPicker({
  fullName,
  photoUrl,
  file,
  onFileChange,
  onRemove,
}: MemberPhotoPickerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPreview({ file, url: reader.result });
      } else {
        setError("Could not preview the selected photo.");
      }
    };
    reader.onerror = () => setError("Could not preview the selected photo.");
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file]);

  useEffect(() => {
    if (cameraOpen && streamRef.current && videoRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {
        setError("Camera preview could not start. Choose a photo from your device instead.");
      });
    }
  }, [cameraOpen]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOpen(false);
  }

  async function acceptFile(selectedFile: File | null) {
    setError("");
    if (!selectedFile) return;
    if (fileInputRef.current) fileInputRef.current.value = "";
    setProcessing(true);
    try {
      const prepared = await prepareImageForUpload(selectedFile, "member_photo");
      if (!mountedRef.current) return;
      if (!prepared.ok) {
        setError(prepared.error);
        return;
      }
      stopCamera();
      setPreview({ file: prepared.file, url: prepared.dataUrl });
      onFileChange(prepared.file);
    } finally {
      if (mountedRef.current) setProcessing(false);
    }
  }

  async function startCamera() {
    setError("");
    if (cameraOpen) return;
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setError("Camera requires HTTPS or localhost. Choose a photo from your device instead.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera is unavailable in this browser. Choose a photo from your device instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "user" } },
        audio: false,
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      setCameraOpen(true);
    } catch (err: unknown) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setError("No camera device was detected. Choose a photo from your gallery instead.");
      } else if (name === "NotReadableError" || name === "TrackStartError") {
        setError("Camera is currently in use by another app. Close it and try again, or choose from gallery.");
      } else {
        setError("Camera permission was denied. Allow camera access in your browser site settings or choose a photo from gallery.");
      }
    }
  }

  function capturePhoto() {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight) {
      setError("Wait for the camera preview to load, then try again.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setError("Could not capture the photo. Choose a photo from your device instead.");
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setError("Could not capture the photo. Please try again.");
          return;
        }
        acceptFile(new File([blob], `member-photo-${Date.now()}.jpg`, { type: "image/jpeg" }));
      },
      "image/jpeg",
      0.9
    );
  }

  const previewUrl = file && preview?.file === file ? preview.url : "";
  const displayUrl = previewUrl || photoUrl || "";

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[#EAE5EF] bg-[#FAF7FC] p-4 sm:flex-row sm:items-center">
      <div className="shrink-0">
        {displayUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={displayUrl}
            alt={`${fullName || "Member"} profile preview`}
            className="h-20 w-20 rounded-xl border border-[#EAE5EF] bg-white object-contain"
          />
        ) : (
          <MemberAvatar fullName={fullName || "Member"} photoUrl={null} size="lg" />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-semibold text-[#18121F]">Profile photo (optional)</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={startCamera} className="min-h-10 gap-1.5">
            <Camera className="h-4 w-4" /> {displayUrl ? "Retake Photo" : "Take Photo"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={processing}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-10 gap-1.5"
          >
            {processing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ImagePlus className="h-4 w-4" />
            )}
            {processing ? "Optimizing…" : displayUrl ? "Choose Another" : "Choose from Gallery"}
          </Button>
          {displayUrl && (
            <Button type="button" size="sm" variant="ghost" onClick={() => {
              setError("");
              onFileChange(null);
              onRemove();
            }} className="min-h-10 gap-1.5 text-rose-700">
              <Trash2 className="h-4 w-4" /> Remove
            </Button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
            onChange={(event) => void acceptFile(event.target.files?.[0] || null)}
            className="sr-only"
            aria-label="Choose a profile photo from your device"
          />
        </div>
        {cameraOpen && (
          <div className="space-y-2">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="max-h-64 w-full rounded-xl bg-black object-contain"
              aria-label="Live camera preview"
            />
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={capturePhoto} className="min-h-10">
                Capture Photo
              </Button>
              <Button type="button" variant="outline" onClick={stopCamera} className="min-h-10">
                Cancel Camera
              </Button>
            </div>
          </div>
        )}
        <p className="text-xs text-[#5F5768]">
          JPG, PNG, WebP, or iPhone HEIC (auto-resized up to 800×800). You can continue without a photo.
        </p>
        {error && <p role="alert" className="text-xs font-medium text-rose-700">{error}</p>}
      </div>
    </div>
  );
}
