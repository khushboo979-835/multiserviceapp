import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  Alert,
  Image,
} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { UploadCloud, Image as ImageIcon, Trash2, CheckCircle2 } from "lucide-react-native";
import { apiClient } from "../../api/apiClient";

interface DeviceImagePickerFieldProps {
  label?: string;
  value: string;
  onChange: (uploadedUrl: string) => void;
  acceptPdf?: boolean;
  helperText?: string;
}

const DEFAULT_CLOUD_NAME =
  process.env.EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME || "gln413tb";
const DEFAULT_UPLOAD_PRESET =
  process.env.EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "inisha_preset";

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not encode selected file"));
      }
    };
    reader.onerror = () => reject(new Error("Failed to read file data"));
    reader.readAsDataURL(blob);
  });

export default function DeviceImagePickerField({
  label = "PRODUCT PHOTO",
  value,
  onChange,
  acceptPdf = false,
  helperText = "Pick photo from Phone Gallery or File Manager",
}: DeviceImagePickerFieldProps) {
  const [uploading, setUploading] = useState(false);
  const [statusNote, setStatusNote] = useState("");
  const [localPreviewUri, setLocalPreviewUri] = useState<string>("");

  const previewSource = localPreviewUri || value;

  const handlePickFromDevice = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: acceptPdf ? ["image/*", "application/pdf"] : ["image/*"],
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const asset = result.assets[0];
      if (!asset?.uri) {
        Alert.alert("Selection Error", "Could not access selected file.");
        return;
      }

      if (asset.size && asset.size > 10 * 1024 * 1024) {
        Alert.alert("File Too Large", "Please choose an image under 10 MB.");
        return;
      }

      const fileName = asset.name || `photo_${Date.now()}.jpg`;
      const mimeType = asset.mimeType || "image/jpeg";
      const isImage = mimeType.startsWith("image/");

      if (isImage) {
        setLocalPreviewUri(asset.uri);
      }

      setUploading(true);
      setStatusNote("Uploading photo...");

      // 1. Primary: Direct multipart upload to Cloudinary (fast, works directly with Android file:// URIs)
      try {
        let sigData: any = null;
        try {
          const sigRes = await apiClient.post("/media/upload-signature");
          if (sigRes.data?.success) {
            sigData = sigRes.data;
          }
        } catch {
          sigData = null;
        }

        const cloudName = sigData?.cloudName || DEFAULT_CLOUD_NAME;
        const form = new FormData();
        form.append("file", {
          uri: asset.uri,
          name: fileName,
          type: mimeType,
        } as any);

        if (sigData?.configured && sigData?.signature && sigData?.apiKey) {
          form.append("api_key", sigData.apiKey);
          form.append("timestamp", String(sigData.timestamp));
          form.append("folder", sigData.folder || "inisha/shops");
          form.append("signature", sigData.signature);
        } else {
          form.append("upload_preset", sigData?.uploadPreset || DEFAULT_UPLOAD_PRESET);
          form.append("folder", "inisha/shops");
        }

        const cloudRes = await fetch(
          `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/auto/upload`,
          {
            method: "POST",
            body: form,
          }
        );
        const cloudJson = await cloudRes.json();
        if (cloudRes.ok && cloudJson?.secure_url) {
          setLocalPreviewUri("");
          onChange(String(cloudJson.secure_url));
          setStatusNote("Uploaded to cloud");
          return;
        }
      } catch (cloudErr) {
        console.warn("Direct cloud upload fallback:", (cloudErr as any)?.message);
      }

      // 2. Fallback: Read file into base64 data URI and upload via Inisha backend
      try {
        const resp = await fetch(asset.uri);
        const blob = await resp.blob();
        const dataUrl = await blobToDataUrl(blob);

        try {
          const backendRes = await apiClient.post(
            "/media/merchant-upload",
            { image: dataUrl, name: fileName },
            { timeout: 30000 }
          );
          if (backendRes.data?.success && backendRes.data?.url) {
            setLocalPreviewUri("");
            onChange(String(backendRes.data.url));
            setStatusNote("Photo uploaded cleanly");
            return;
          }
        } catch {
          // Even if upload request is offline, inline data URI still saves inside product
        }

        setLocalPreviewUri("");
        onChange(dataUrl);
        setStatusNote("Photo attached from device");
      } catch (readErr: any) {
        Alert.alert(
          "Upload Failed",
          readErr?.message || "Could not read selected file. Please choose another photo."
        );
      }
    } catch (err: any) {
      Alert.alert("Picker Error", err?.message || "Could not open gallery or file manager.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>

      {previewSource ? (
        <View style={styles.previewCard}>
          {previewSource.startsWith("data:application/pdf") || previewSource.toLowerCase().endsWith(".pdf") ? (
            <View style={styles.pdfPreview}>
              <CheckCircle2 size={24} color="#059669" />
              <Text style={styles.pdfLabel}>Document Attached</Text>
            </View>
          ) : (
            <Image
              source={{ uri: previewSource }}
              style={styles.previewImg}
              resizeMode="cover"
            />
          )}
          <View style={styles.previewActions}>
            <TouchableOpacity
              onPress={handlePickFromDevice}
              disabled={uploading}
              style={styles.changeBtn}
            >
              {uploading ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <UploadCloud size={15} color="#ffffff" />
                  <Text style={styles.changeBtnText}>Change Photo</Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setLocalPreviewUri("");
                setStatusNote("");
                onChange("");
              }}
              disabled={uploading}
              style={styles.removeBtn}
            >
              <Trash2 size={15} color="#dc2626" />
            </TouchableOpacity>
          </View>
          {statusNote ? <Text style={styles.statusText}>{statusNote}</Text> : null}
        </View>
      ) : (
        <TouchableOpacity
          onPress={handlePickFromDevice}
          disabled={uploading}
          activeOpacity={0.85}
          style={styles.uploadBox}
        >
          {uploading ? (
            <>
              <ActivityIndicator size="small" color="#059669" />
              <Text style={styles.uploadTitle}>{statusNote || "Uploading..."}</Text>
            </>
          ) : (
            <>
              <View style={styles.uploadIconWrap}>
                <ImageIcon size={20} color="#059669" />
              </View>
              <Text style={styles.uploadTitle}>Select from Gallery / File Manager</Text>
              <Text style={styles.uploadSub}>{helperText}</Text>
            </>
          )}
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: 8, marginBottom: 4 },
  label: { fontSize: 11, fontWeight: "800", color: "#475569", marginBottom: 6 },
  uploadBox: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#10b981",
    backgroundColor: "#ecfdf5",
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  uploadIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#d1fae5",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  uploadTitle: { fontSize: 13, fontWeight: "800", color: "#065f46", textAlign: "center" },
  uploadSub: { fontSize: 11, color: "#047857", textAlign: "center" },
  previewCard: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 14,
    backgroundColor: "#f8fafc",
    padding: 8,
    gap: 8,
  },
  previewImg: {
    width: "100%",
    height: 130,
    borderRadius: 10,
    backgroundColor: "#e2e8f0",
  },
  pdfPreview: {
    height: 70,
    borderRadius: 10,
    backgroundColor: "#ecfdf5",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  pdfLabel: { fontSize: 12, fontWeight: "800", color: "#065f46" },
  previewActions: { flexDirection: "row", gap: 8, alignItems: "center" },
  changeBtn: {
    flex: 1,
    flexDirection: "row",
    gap: 6,
    backgroundColor: "#0f172a",
    paddingVertical: 9,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  changeBtnText: { color: "#ffffff", fontWeight: "800", fontSize: 12 },
  removeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: "#fee2e2",
    borderWidth: 1,
    borderColor: "#fecaca",
    alignItems: "center",
    justifyContent: "center",
  },
  statusText: { fontSize: 11, color: "#059669", fontWeight: "700", textAlign: "center" },
});
