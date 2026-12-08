param([Parameter(Mandatory = $true)][int]$AppPid, [string]$Folder, [switch]$Cancel, [switch]$SessionSave)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class PickerWindows {
    public delegate bool Enumerator(IntPtr handle, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(Enumerator call, IntPtr data);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr handle, out int pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr handle, StringBuilder buf, int max);
    [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr hwnd, int id);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr param, IntPtr data);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr hwnd, uint msg, IntPtr param, string text);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr hwnd, Enumerator call, IntPtr data);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder buf, int max);
    [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr hwnd);
    public static IntPtr FolderEdit(IntPtr hwnd) {
        IntPtr found=IntPtr.Zero;
        EnumChildWindows(hwnd,(child,unused)=>{
            var name=new StringBuilder(64); GetClassName(child,name,64);
            if(name.ToString()!="Edit") return true;
            for(var p=child; p!=IntPtr.Zero && p!=hwnd; p=GetParent(p)) {
                if(GetDlgCtrlID(p)==1152) {found=child;return false;}
            }
            return true;
        },IntPtr.Zero);
        return found;
    }
    public static IntPtr Find(int pid, string title) {
        IntPtr found = IntPtr.Zero;
        EnumWindows((window, unused) => {
            int owner; GetWindowThreadProcessId(window, out owner);
            if (owner != pid) return true;
            var name = new StringBuilder(256); GetWindowText(window, name, name.Capacity);
            if (name.ToString() != title) return true;
            found = window; return false;
        }, IntPtr.Zero);
        return found;
    }
}
'@
$hwnd = [IntPtr]::Zero
$title = if ($SessionSave) { 'Save Video Tagger session' } else { 'Choose the spreadsheet export folder' }
for ($i = 0; $i -lt 40; $i++) {
    $hwnd = [PickerWindows]::Find($AppPid, $title)
    if ($hwnd -ne [IntPtr]::Zero) { break }
    Start-Sleep -Milliseconds 200
}
if ($hwnd -eq [IntPtr]::Zero) { throw "Native dialog '$title' was not detected." }
if ($Cancel) {
    if (![PickerWindows]::PostMessage($hwnd, 0x111, [IntPtr]2, [IntPtr]::Zero)) { throw 'Picker Cancel failed.' }
    return
}
$editHwnd = [PickerWindows]::FolderEdit($hwnd)
if ($editHwnd -eq [IntPtr]::Zero) { throw "The path field in '$title' was not found." }
[void][PickerWindows]::SendMessage($editHwnd, 0xC, [IntPtr]::Zero, $Folder)
$select = [PickerWindows]::GetDlgItem($hwnd, 1)
if ($select -eq [IntPtr]::Zero -or ![PickerWindows]::PostMessage($hwnd, 0x111, [IntPtr]1, $select)) { throw 'Picker confirmation failed.' }
