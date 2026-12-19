// Interactive, non-elevating restart helper. Accept no arguments or paths from
// the server. Resolve the sibling installation via the Windows known folder.
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0601
#include <windows.h>
#include <shlobj.h>
#include <wchar.h>

static int exists(const wchar_t *path) {
    if (GetFileAttributesW(path) != INVALID_FILE_ATTRIBUTES) return 1;
    DWORD e = GetLastError();
    return e == ERROR_FILE_NOT_FOUND || e == ERROR_PATH_NOT_FOUND ? 0 : -1;
}

int main(void) {
    wchar_t root[MAX_PATH], dir[MAX_PATH], exe[MAX_PATH], pending[MAX_PATH],
        busy[MAX_PATH], recovery[MAX_PATH];
    if (SHGetFolderPathW(NULL, CSIDL_PROGRAM_FILES, NULL, 0, root) != S_OK ||
        wcslen(root) > MAX_PATH - 64) return 1;
    swprintf(dir, MAX_PATH, L"%ls\\HotelQR POS", root);
    swprintf(exe, MAX_PATH, L"%ls\\HotelQR POS.exe", dir);
    swprintf(pending, MAX_PATH, L"%ls\\HotelQR Updates\\pending.txt", root);
    swprintf(busy, MAX_PATH, L"%ls\\HotelQR Updates\\applying", root);
    swprintf(recovery, MAX_PATH, L"%ls\\HotelQR Updates\\restore.json", root);
    if (exists(exe) != 1 || exists(pending) != 1) return 2;
    DWORD written = 0;
    if (!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), "READY\n", 6, &written, NULL) ||
        written != 6) return 3;
    for (int i = 0; i < 900; ++i) {
        Sleep(2000);
        if (exists(busy) || exists(recovery)) continue;
        int staged = exists(pending);
        if (staged < 0 || (staged && i < 120)) continue;
        if (exists(exe) != 1) return 4;
        STARTUPINFOW si = {0};
        PROCESS_INFORMATION pi = {0};
        si.cb = sizeof(si);
        if (!CreateProcessW(exe, NULL, NULL, NULL, FALSE, 0, NULL, dir, &si, &pi)) return 5;
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
        return 0;
    }
    return 6;
}
