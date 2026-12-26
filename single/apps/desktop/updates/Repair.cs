// One administrator-run package, with no remote configuration or downloads.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.ServiceProcess;
using System.Text.RegularExpressions;
using Microsoft.Win32;

class Repair {
 const string Title="HotelQR POS | Windows updater repair";
 const string Root="d2e9fb3aa5099c1fec02c9bf56baca838b744b343091354fc31e2e6fe68b63bf";
 const string Publisher="d06f9866ec0d924aaa81c0204306fe243b214363913ce9e7dd6bd466bc71aa84";
 const string Service="HotelQRUpdates";
 static readonly string home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"HotelQR Updates");
 static readonly string exe=Path.Combine(home,Service+".exe");
 static readonly TimeSpan timeout=TimeSpan.FromSeconds(45);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]
 static extern int MessageBox(IntPtr h,string message,string title,uint flags);
 static void Require(bool valid,string message){if(!valid)throw new InvalidOperationException(message);}
 static string Hash(byte[] bytes){
  using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
 }
 static byte[] Resource(string name,string digest){
  using(var s=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
  using(var m=new MemoryStream()){
   s.CopyTo(m);
   var data=m.ToArray();
   Require(Hash(data)==digest,"Damaged repair package. Download it again from QR Admin.");
   return data;
  }
 }
 static bool Certificate(StoreName store,byte[] data,bool remove){
  using(var s=new X509Store(store,StoreLocation.LocalMachine)){
   s.Open(OpenFlags.ReadWrite|OpenFlags.OpenExistingOnly);
   var cert=new X509Certificate2(data);
   if(remove)s.Remove(cert);
   else if(!s.Certificates.Contains(cert)){s.Add(cert);return true;}
   return false;
  }
 }
 static void Signed(string path){
  var ps=Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe");
  string check="$ErrorActionPreference='Stop';$s=Get-AuthenticodeSignature -LiteralPath $env:HQR_REPAIR_FILE;"+
   "if($s.Status -ne 'Valid' -or !$s.TimeStamperCertificate -or [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($s.SignerCertificate.RawData)).Replace('-','') -ne '"+Publisher+"'){exit 1};exit 0";
  var info=new ProcessStartInfo(ps,"-NonInteractive -NoLogo -NoProfile -Command \""+check+"\""){UseShellExecute=false,WorkingDirectory=home,CreateNoWindow=true};
  info.EnvironmentVariables["HQR_REPAIR_FILE"]=path;
  using(var proc=Process.Start(info)){
   Require(proc.WaitForExit(90000)&&proc.ExitCode==0,"Windows could not verify the signature and timestamp of "+Path.GetFileName(path)+". Check Windows trust, updates and system time.");
  }
 }
 // The installed helper is tied to its own app and edition. An old helper
 // left by a rollback must never replace the service for a different release.
 internal static bool Supports(string version,string target){
  return !String.IsNullOrEmpty(target)?String.Equals(version,target,StringComparison.Ordinal):
   Regex.IsMatch(version,@"\A1\.0\.0-rc\.(2[6-9]|3[0-5])(-legacy)?\z");
 }
 static void Idle(){
  using(var profiles=Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList")){
   foreach(var name in profiles.GetSubKeyNames())using(var key=profiles.OpenSubKey(name)){
    string profile=key.GetValue("ProfileImagePath") as string;
    if(!String.IsNullOrEmpty(profile))
     Require(!File.Exists(Path.Combine(profile,@"AppData\Roaming\HotelQR Shared POS\pending-work")),"Sync pending orders, payments and offline work in all Windows profiles before repair.");
   }
  }
  Require(Process.GetProcessesByName("HotelQR POS").Length==0,"Sync and close HotelQR POS in every session first.");
  foreach(string name in new[]{"applying","restore.json","restore.json.tmp","result","pending.txt"})
   Require(!File.Exists(Path.Combine(home,name)),"Update or recovery in progress. Finish that operation before repair.");
 }
 static void Start(ServiceController svc){
  svc.Refresh();
  if(svc.Status==ServiceControllerStatus.Stopped)svc.Start();
  svc.WaitForStatus(ServiceControllerStatus.Running,timeout);
 }
 static string Installed(){
  return (string)Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\HotelQRPOS","DisplayVersion","")??"";
 }
 static void Run(byte[] ca,byte[] publisher,byte[] standard,byte[] legacy){
  var version=Installed();
  Require(Supports(version,Pins.Target),"This repair tool does not match the installed POS. Use the matching full installer.");
  bool win7=version.EndsWith("-legacy",StringComparison.Ordinal);
  var os=Environment.OSVersion.Version;
  Require(win7?(os.Major==6&&os.Minor==1&&os.Build>=7601):os.Major>=10,"Windows version does not match the installed edition.");
  var image=(string)Registry.GetValue(@"HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Services\HotelQRUpdates","ImagePath","");
  Require(File.Exists(exe)&&String.Equals((image??"").Trim('"'),exe,StringComparison.OrdinalIgnoreCase)&&
   (File.GetAttributes(home)&FileAttributes.ReparsePoint)==0&&(File.GetAttributes(exe)&FileAttributes.ReparsePoint)==0,"Unexpected service location. Use the full installer.");
  var payload=win7?legacy:standard;
  Require(payload!=null,"Repair package does not match the installed Windows edition.");
  // An in-app launch returns to POS after UAC and then closes the cashier window.
  for(int n=0;n<40&&Process.GetProcessesByName("HotelQR POS").Length>0;n++)System.Threading.Thread.Sleep(250);
  Idle();
  using(var guard=new FileStream(Path.Combine(home,"repair.lock"),FileMode.OpenOrCreate,FileAccess.Write,FileShare.None)){
  var incoming=Path.Combine(home,"repair-"+Guid.NewGuid().ToString("N")+".exe");
  var prior=incoming+".prior";
  if(MessageBox(IntPtr.Zero,"Repair the "+(win7?"Legacy":"Standard")+" updater for "+version+" on this managed hotel computer?\n\nThis installs the hotel software CA and trusted publisher for all users and replaces only the Windows update service. Confirm this CA SHA-256 with IT first.\n\n"+Root+"\n\nPOS, terminal approval, printer settings and order data stay in place.",Title,0x124)!=6)return;
  bool rootAdded=false,signerAdded=false,success=false;
  using(var svc=new ServiceController(Service)){
   try{
    using(var f=new FileStream(incoming,FileMode.CreateNew,FileAccess.Write))f.Write(payload,0,payload.Length);
    rootAdded=Certificate(StoreName.Root,ca,false);
    signerAdded=Certificate(StoreName.TrustedPublisher,publisher,false);
    Signed(Assembly.GetExecutingAssembly().Location);Signed(incoming);
    Require(Hash(File.ReadAllBytes(incoming))==Hash(payload),"Repair payload changed.");
    Idle();
    bool running=svc.Status==ServiceControllerStatus.Running;
    if(running)svc.Stop();
    try{
     svc.WaitForStatus(ServiceControllerStatus.Stopped,timeout);
     Idle();
     Require(Installed()==version,"POS changed during repair. Reopen the installed repair tool.");
     File.Replace(incoming,exe,prior);
     Start(svc);
     success=true;
    }catch{
     if(File.Exists(prior)){
      svc.Refresh();
      if(svc.Status==ServiceControllerStatus.Running)svc.Stop();
      svc.WaitForStatus(ServiceControllerStatus.Stopped,timeout);
      File.Replace(prior,exe,null);
     }
     if(running)Start(svc);
     throw;
    }
    File.Delete(prior);
   }finally{
    if(!success){
     if(signerAdded)Certificate(StoreName.TrustedPublisher,publisher,true);
     if(rootAdded)Certificate(StoreName.Root,ca,true);
    }
    if(File.Exists(incoming))File.Delete(incoming);
   }
  }
  }
  MessageBox(IntPtr.Zero,"Windows updater repaired and running. POS is still "+version+".\n\nReopen HotelQR POS normally. Check for updates in POS terminal settings.",Title,64);
 }
 static int Main(string[] args){
  try{
   var ca=Resource("root",Root);var publisher=Resource("signer",Publisher);
   var standard=String.IsNullOrEmpty(Pins.Standard)?null:Resource("standard",Pins.Standard);
   var legacy=String.IsNullOrEmpty(Pins.Legacy)?null:Resource("legacy",Pins.Legacy);
   Require(String.IsNullOrEmpty(Pins.Target)?standard!=null&&legacy!=null:
    (Pins.Target.EndsWith("-legacy",StringComparison.Ordinal)?legacy!=null&&standard==null:standard!=null&&legacy==null),"Incomplete service package.");
   if(args.Length==1&&args[0]=="/verify"){Console.WriteLine("Verified service payload and public certificates for "+(String.IsNullOrEmpty(Pins.Target)?"both editions":Pins.Target)+".");return 0;}
   if(Environment.OSVersion.Platform!=PlatformID.Win32NT||args.Length!=0)return 2;
   Run(ca,publisher,standard,legacy);return 0;
  }catch(Exception e){
   if(Environment.OSVersion.Platform==PlatformID.Win32NT)MessageBox(IntPtr.Zero,e.Message,Title,16);
   return 1;
  }
 }
}
