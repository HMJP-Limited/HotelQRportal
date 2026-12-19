import { NativeModules, Platform } from 'react-native';
import * as Print from 'expo-print';

// Android waits for a terminal spooler state or a bounded timeout. The native adapter retains a read
// handle through the final write, so callers may delete their cache file.
export async function systemPrint(uri: string) {
  if (Platform.OS !== 'android') return Print.printAsync({ uri });
  const printer = NativeModules.HotelPrinter;
  if (!printer?.systemPrint)
    throw Error('Android printing is unavailable. Use Share PDF or update the app.');
  return await printer.systemPrint(uri);
}
