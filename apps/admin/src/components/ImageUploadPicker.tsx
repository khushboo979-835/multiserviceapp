import React, { useState, useRef } from "react";
import { UploadCloud, X, Check, Loader2, FileText, ExternalLink } from "lucide-react";
import apiClient from "../api/apiClient";

interface ImageUploadPickerProps {
  value: string;
  onChange: (imageUrl: string) => void;
  label?: string;
  placeholderText?: string;
  accept?: string;
}

const CLOUD_NAME = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || "gln413tb";
const UPLOAD_PRESET = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "inisha_preset";

const compressImage = (file: File, maxWidth = 1200, maxHeight = 900, quality = 0.82): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > maxWidth || height > maxHeight) {
          if (width / height > maxWidth / maxHeight) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(event.target?.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => resolve(event.target?.result as string);
      img.src = event.target?.result as string;
    };
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
};

export default function ImageUploadPicker({
  value,
  onChange,
  label = "Upload Image / Document",
  placeholderText = "Click or drag & drop from Gallery, Camera, or File Manager",
  accept = "image/*,.pdf",
}: ImageUploadPickerProps) {
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const uploadFile = async (file: File) => {
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const isImage = file.type.startsWith("image/");

    if (!isImage && !isPdf) {
      alert("Please select a valid image (JPG, PNG, WebP) or PDF document.");
      return;
    }

    setUploading(true);
    setUploadError("");

    try {
      const formData = new FormData();
      if (isPdf) {
        formData.append("file", file);
      } else {
        const compressedDataUrl = await compressImage(file);
        formData.append("file", compressedDataUrl);
      }

      formData.append("upload_preset", UPLOAD_PRESET);
      formData.append("folder", "inisha/catalog");

      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUD_NAME)}/auto/upload`,
        {
          method: "POST",
          body: formData,
        }
      );

      const result = await response.json();
      if (response.ok && result.secure_url) {
        onChange(result.secure_url);
        return;
      }

      // Fallback for images if Cloudinary preset throttles
      if (isImage) {
        const compressedDataUrl = await compressImage(file);
        onChange(compressedDataUrl);
      } else {
        setUploadError(result?.error?.message || "PDF upload failed. Please try again.");
      }
    } catch (error: any) {
      console.error("File upload error:", error);
      setUploadError("Upload failed. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await uploadFile(file);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await uploadFile(file);
  };

  const handleRemoveImage = async () => {
    const oldUrl = value;
    onChange("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    if (oldUrl && oldUrl.includes("cloudinary.com")) {
      try {
        await apiClient.delete("/media/cloudinary-asset", { data: { url: oldUrl } });
      } catch {}
    }
  };

  const isPdfValue = value && (value.toLowerCase().endsWith(".pdf") || value.includes("/raw/upload"));

  return (
    <div className="space-y-1.5">
      <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider">
        {label}
      </label>

      <input
        ref={fileInputRef}
        type="file"
        accept={accept}
        onChange={handleFileChange}
        className="hidden"
      />

      {value ? (
        <div className="relative group rounded-2xl overflow-hidden border-2 border-slate-200 bg-slate-50 p-2.5 flex items-center gap-3">
          {isPdfValue ? (
            <div className="w-14 h-14 rounded-xl bg-red-50 border border-red-200 flex flex-col items-center justify-center text-red-600 shrink-0">
              <FileText size={22} />
              <span className="text-[9px] font-black mt-0.5">PDF</span>
            </div>
          ) : (
            <img
              src={value}
              alt="Preview"
              className="w-14 h-14 rounded-xl object-contain border border-slate-200 shadow-sm bg-white p-1 shrink-0"
              onError={(event) => {
                event.currentTarget.src = "/brand-logo.png";
              }}
            />
          )}
          <div className="flex-1 min-w-0">
            <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Check size={14} className="text-emerald-500 shrink-0" />
              {isPdfValue ? "Document Uploaded" : "File Uploaded to Cloudinary"}
            </span>
            <p className="text-[10px] text-slate-500 truncate mt-0.5 font-mono">
              {value.startsWith("data:") ? "Compressed Local Upload" : value}
            </p>
            <div className="flex items-center gap-3 mt-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="text-[11px] font-bold text-blue-600 hover:underline flex items-center gap-1"
              >
                {uploading ? (
                  <>
                    <Loader2 size={12} className="animate-spin" /> Uploading...
                  </>
                ) : (
                  "Replace File"
                )}
              </button>
              {value.startsWith("http") && (
                <a
                  href={value}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] font-bold text-slate-600 hover:text-slate-900 flex items-center gap-1"
                >
                  <ExternalLink size={11} /> View
                </a>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleRemoveImage}
            className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition mr-1"
            title="Remove File"
          >
            <X size={16} />
          </button>
        </div>
      ) : (
        <div
          onClick={() => !uploading && fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-2xl p-4 flex flex-col items-center justify-center cursor-pointer group text-center transition ${
            uploading
              ? "bg-red-50/40 border-red-300 cursor-not-allowed"
              : isDragging
              ? "border-red-500 bg-red-50/40"
              : "border-slate-300 hover:border-red-500 bg-slate-50 hover:bg-red-50/20"
          }`}
        >
          <div className="w-10 h-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center mb-2 group-hover:scale-110 transition">
            {uploading ? <Loader2 size={20} className="animate-spin" /> : <UploadCloud size={20} />}
          </div>
          <span className="text-xs font-black text-slate-800">
            {uploading ? "Uploading to Cloudinary..." : placeholderText}
          </span>
          <span className="text-[10px] text-slate-500 mt-0.5">
            Direct Gallery / Camera / File Manager • Auto-saved to Cloudinary CDN
          </span>
        </div>
      )}

      {uploadError && (
        <p role="alert" className="text-xs font-medium text-red-600">
          {uploadError}
        </p>
      )}
    </div>
  );
}
