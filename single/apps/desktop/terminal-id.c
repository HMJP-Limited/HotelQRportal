// Machine-wide device registration only. No account, password or session is stored here.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <bcrypt.h>
#include <dpapi.h>
#include <string.h>

static const wchar_t keyName[] = L"SOFTWARE\\HotelQR\\SharedPOS";
static const wchar_t valueName[] = L"RegistrationV1";

static BOOL loadOrCreate(HKEY key, BOOL install, BYTE identity[32]) {
    BYTE bytes[8192];
    DWORD size = sizeof bytes, type;
    LONG result = RegQueryValueExW(key, valueName, NULL, &type, bytes, &size);
    DATA_BLOB out = {0};
    if (result == ERROR_FILE_NOT_FOUND && install) {
        if (BCryptGenRandom(NULL, identity, 32, BCRYPT_USE_SYSTEM_PREFERRED_RNG) != 0)
            return FALSE;
        DATA_BLOB raw = {32, identity};
        if (!CryptProtectData(&raw, L"HotelQR POS device", NULL, NULL, NULL,
                              CRYPTPROTECT_LOCAL_MACHINE | CRYPTPROTECT_UI_FORBIDDEN, &out))
            return FALSE;
        result = RegSetValueExW(key, valueName, 0, REG_BINARY, out.pbData, out.cbData);
        LocalFree(out.pbData);
        return result == ERROR_SUCCESS;
    }
    // Never silently rotate an existing registration on upgrade or a decryption error.
    if (result != ERROR_SUCCESS || type != REG_BINARY || !size) return FALSE;
    DATA_BLOB encrypted = {size, bytes};
    if (!CryptUnprotectData(&encrypted, NULL, NULL, NULL, NULL, CRYPTPROTECT_UI_FORBIDDEN, &out))
        return FALSE;
    BOOL valid = out.cbData == 32;
    if (valid) memcpy(identity, out.pbData, 32);
    SecureZeroMemory(out.pbData, out.cbData);
    LocalFree(out.pbData);
    return valid;
}

int main(int argc, char **argv) {
    if (argc != 2) return 1;
    BOOL install = strcmp(argv[1], "install") == 0;
    HANDLE pipe = GetStdHandle(STD_OUTPUT_HANDLE);
    if (!install && (strcmp(argv[1], "read") || GetFileType(pipe) != FILE_TYPE_PIPE)) return 1;
    HKEY key;
    LONG result = install
        ? RegCreateKeyExW(HKEY_LOCAL_MACHINE, keyName, 0, NULL, 0,
                          KEY_QUERY_VALUE | KEY_SET_VALUE | KEY_WOW64_64KEY, NULL, &key, NULL)
        : RegOpenKeyExW(HKEY_LOCAL_MACHINE, keyName, 0, KEY_QUERY_VALUE | KEY_WOW64_64KEY, &key);
    if (result != ERROR_SUCCESS) return 2;
    BYTE identity[32] = {0};
    BOOL ok = loadOrCreate(key, install, identity);
    RegCloseKey(key);
    if (ok && !install) {
        DWORD written = 0;
        ok = WriteFile(pipe, identity, sizeof identity, &written, NULL) && written == sizeof identity;
    }
    SecureZeroMemory(identity, sizeof identity);
    return ok ? 0 : 3;
}
