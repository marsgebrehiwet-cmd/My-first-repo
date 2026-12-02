import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

export type Shot = { uri: string; base64: string };

/** Longest side ≤ 2000 px, JPEG 0.75: readable for the AI, small to upload. */
async function prepare(a: ImagePicker.ImagePickerAsset): Promise<Shot> {
  const ctx = ImageManipulator.manipulate(a.uri);
  if (Math.max(a.width, a.height) > 2000) ctx.resize(a.width >= a.height ? { width: 2000 } : { height: 2000 });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ compress: 0.75, format: SaveFormat.JPEG, base64: true });
  return { uri: out.uri, base64: out.base64 ?? '' };
}

export async function takePhoto(): Promise<Shot[] | 'denied'> {
  if (Platform.OS !== 'web') {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) return 'denied';
  }
  const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
  if (r.canceled) return [];
  return Promise.all(r.assets.map(prepare));
}

export async function pickPhotos(): Promise<Shot[]> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 10, quality: 0.9 });
  if (r.canceled) return [];
  return Promise.all(r.assets.map(prepare));
}

/** Hands the CSV to the share sheet (mail, Drive, Files…). On the web it downloads. */
export async function shareCsv(name: string, text: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    const g = globalThis as unknown as { document?: { createElement: (t: string) => { href: string; download: string; click: () => void } }; URL?: { createObjectURL: (b: Blob) => string } };
    if (!g.document || !g.URL) return false;
    const a = g.document.createElement('a');
    a.href = g.URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' }));
    a.download = name;
    a.click();
    return true;
  }
  const f = new File(Paths.cache, name);
  f.create({ overwrite: true });
  f.write('﻿' + text);
  if (!(await Sharing.isAvailableAsync())) return false;
  await Sharing.shareAsync(f.uri, { mimeType: 'text/csv', dialogTitle: name, UTI: 'public.comma-separated-values-text' });
  return true;
}
