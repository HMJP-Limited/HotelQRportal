// .NET Framework 4.7.2+, x64. No inbound port or user-supplied install commands.
using System;
using System.IO;
using System.Net;
using System.Diagnostics;
using System.ServiceProcess;
using System.Runtime.Serialization.Json;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Text.RegularExpressions;
using Microsoft.Win32;

public class SignedFile { public string data,signature; }
public class Release { public string version,product,platform,sha256,archive,app,helper,publisher; public long expires,size; }
public class Plan { public SignedFile target,recovery; public string job; public bool ready,rollback; public int seconds; }
public class Report { public string version,status,job; }
public class ProgressReport : Report { public int percent; public string blocker; }
public class FailureReport : Report { public string reason; }
public class Updater : ServiceBase {
 const string Api="https://staff.ternopildew.ltd.ng/api/v1/staff/pos-updates";
 const string Origin="https://updates.ternopildew.com/windows/";
 const string Publisher="__PUBLISHER__";
 static string home=AppDomain.CurrentDomain.BaseDirectory;
 static string install=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"HotelQR POS");
 static string recovery=Path.Combine(home,"restore.json");
 static string pending=Path.Combine(home,"pending.txt");
 static string active=Path.Combine(home,"applying");
 static string log=Path.Combine(home,"update.log");
 static string Version(){return (string)Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\HotelQRPOS","DisplayVersion",null);}
 static void Write(string status) {
  try {
   if(File.Exists(log)&&new FileInfo(log).Length>262144)File.Delete(log);
   File.AppendAllText(log,DateTime.UtcNow.ToString("o")+" "+Version()+" "+status+Environment.NewLine);
  }catch(IOException){}
 }
 static void Check(bool good,string code){if(!good)throw new InvalidDataException(code);}
 static T Decode<T>(byte[] bytes){using(var input=new MemoryStream(bytes))return (T)new DataContractJsonSerializer(typeof(T)).ReadObject(input);}
 static byte[] Encode<T>(T obj){using(var data=new MemoryStream()){new DataContractJsonSerializer(typeof(T)).WriteObject(data,obj);return data.ToArray();}}
 static string Hex(byte[] value){return BitConverter.ToString(value).Replace("-","").ToLowerInvariant();}
 static string Hash(string path){using(var f=File.OpenRead(path))using(var h=SHA256.Create())return Hex(h.ComputeHash(f));}
 static Release Verify(SignedFile file,bool restore=false){
  byte[] bytes=Convert.FromBase64String(file.data);
  using(var rsa=new RSACryptoServiceProvider()){
   rsa.PersistKeyInCsp=false;
   rsa.FromXmlString("<RSAKeyValue><Modulus>__MODULUS__</Modulus><Exponent>AQAB</Exponent></RSAKeyValue>");
   Check(rsa.VerifyData(bytes,"SHA256",Convert.FromBase64String(file.signature)),"manifest signature");
  }
  var p=Decode<Release>(bytes);
#if LEGACY
  Check(p.platform=="win7-x64"&&p.version.EndsWith("-legacy",StringComparison.Ordinal),"wrong edition");
#else
  Check(p.platform=="win-x64"&&!p.version.EndsWith("-legacy",StringComparison.Ordinal),"wrong edition");
#endif
  Check(p.product=="HotelQR POS"&&p.publisher==Publisher&&Regex.IsMatch(p.sha256,"^[0-9a-f]{64}$")
    && p.size>0&&p.size<450000000&&(restore||p.expires>DateTimeOffset.UtcNow.ToUnixTimeSeconds()),"incompatible or expired release");
  return p;
 }
 static HttpWebRequest Request(string url){
  var req=(HttpWebRequest)WebRequest.Create(url);
  req.AllowAutoRedirect=false;req.Timeout=60000;req.ReadWriteTimeout=60000;
  req.UserAgent="HotelQRUpdater/1";req.Proxy=null;
  return req;
 }
 static void Copy(HttpWebRequest req,Stream dest,long limit, Action<long> progress=null){
  using(var response=(HttpWebResponse)req.GetResponse()){
   Check(response.StatusCode==HttpStatusCode.OK&&response.ContentLength<=limit,"response");
   using(var input=response.GetResponseStream()){
    var buf=new byte[65536];int n;
    while((n=input.Read(buf,0,buf.Length))>0){limit-=n;Check(limit>=0,"size");dest.Write(buf,0,n);if(progress!=null)progress(dest.Position);}
   }
  }
 }
 static Plan Poll(string status,string job="",string reason=null,int percent=-1,string blocker=null){
  var req=Request(Api);
  var encrypted=(byte[])Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\HotelQR\SharedPOS","RegistrationV1",null);
  var id=ProtectedData.Unprotect(encrypted,null,DataProtectionScope.LocalMachine);
  Check(id.Length==32,"registration");
  req.Headers["Authorization"]="Device "+Convert.ToBase64String(id).TrimEnd(new char[]{'='}).Replace('+','-').Replace('/','_');
  Array.Clear(id,0,id.Length);
  req.ContentType="application/json";req.Method="POST";
  var bytes=percent>=0 ? Encode(new ProgressReport{version=Version(),status=status,job=job,percent=percent,blocker=blocker??"idle"}) : reason==null ? Encode(new Report{version=Version(),status=status,job=job})
   : Encode(new FailureReport{version=Version(),status=status,job=job,reason=reason});
  req.ContentLength=bytes.Length;
  using(var output=req.GetRequestStream())output.Write(bytes,0,bytes.Length);
  using(var input=new MemoryStream()){Copy(req,input,32768);return Decode<Plan>(input.ToArray());}
 }
 static void Authenticode(string path){
  // Read only a fixed system tool and a path derived from signed, validated SHA-256.
  var ps=Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe");
#if LEGACY
  // Match Legacy Setup's working-directory-based PowerShell 5.1 check.
  // Never interpolate a path supplied by a user, the portal or a server.
  var file=Path.GetFileName(path);
  Check(Regex.IsMatch(file,@"\A[a-f0-9]{64}\.exe\z") && path==Path.Combine(home,file),"publisher");
  string code="$ErrorActionPreference='Stop';try { $s=Get-AuthenticodeSignature -LiteralPath '.\\"+file+"';"+
   "if($s.Status -ne 'Valid'){exit (20+[int]$s.Status)};"+
   "if(!$s.TimeStamperCertificate){exit 11};"+
   "if([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($s.SignerCertificate.RawData)).Replace('-','') -ne '"+Publisher+"'){exit 12};"+
   "exit 0 } catch {exit 13}";
  using(var proc=Process.Start(new ProcessStartInfo(ps,"-NoLogo -NoProfile -NonInteractive -Command \""+code+"\""){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=home})){
   int result=proc.WaitForExit(90000)?proc.ExitCode:-1;
   if(result!=0)Write("Publisher check "+file.Substring(0,8)+" "+(result==11?"missing timestamp":result==12?"unexpected signer":result==13?"PowerShell error":result>=20&&result<=30?"SignatureStatus "+(result-20):"process exit "+result));
   Check(result==0,"publisher");
  }
#else
  string code="$s=Get-AuthenticodeSignature -LiteralPath '"+path.Replace("'","''")+"';if($s.Status -ne 'Valid' -or !$s.TimeStamperCertificate -or [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($s.SignerCertificate.RawData)).Replace('-','') -ne '"+Publisher+"'){exit 1};exit 0";
  using(var proc=Process.Start(new ProcessStartInfo(ps,"-NoLogo -NoProfile -NonInteractive -EncodedCommand "+Convert.ToBase64String(Encoding.Unicode.GetBytes(code))){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=home})){
   Check(proc.WaitForExit(90000)&&proc.ExitCode==0,"publisher");
  }
#endif
 }
 static string Package(Release p,string job=null){
  string path=Path.Combine(home,p.sha256+".exe");
  if(!File.Exists(path)||new FileInfo(path).Length!=p.size||Hash(path)!=p.sha256){
   File.Delete(path);
   foreach(string url in new[]{Origin+p.sha256+".exe",Api+"/files/"+p.sha256}){
    try{
     int last=0;
     using(var f=File.Create(path+".part"))Copy(Request(url),f,p.size,delegate(long count){
       if(job==null)return;
       int pc=(int)(count*100/p.size);
       if(pc>=last+10 && pc<100){
         last=pc;
         var gate=Poll("downloading",job,null,pc);
         Check(gate.job==job,"assignment changed");
       }
     });
     Check(new FileInfo(path+".part").Length==p.size && Hash(path+".part")==p.sha256,"package hash");
     File.Move(path+".part",path);Write("Verified download "+new Uri(url).Host);break;
    } catch(Exception e){
     if(!(e is WebException || e is IOException || e is InvalidDataException) || url.StartsWith(Api))throw;
     Write("Retrying through staff portal: "+Failure(e));
    }
    finally{File.Delete(path+".part");}
   }
  }
  Authenticode(path);
  return path;
 }
 // Report only a small, known set of causes. Paths and credentials stay local.
 static string Failure(Exception e){
  var web=e as WebException;
  if(web!=null){
   if(web.Status==WebExceptionStatus.TrustFailure || web.Status==WebExceptionStatus.SecureChannelFailure)return "tls";
   if(web.Status==WebExceptionStatus.Timeout)return "timeout";
   return "network";
  }
  if(e is InvalidDataException){
   if(e.Message=="publisher")return "publisher";
   if(e.Message=="package hash" || e.Message=="size")return "integrity";
  }
  if(e is UnauthorizedAccessException || e is IOException)return "storage";
  return "service";
 }
 static bool Busy(){return Blocker()!=null;}
 static string Blocker(){
  if(Process.GetProcessesByName("HotelQR POS").Length!=0)return "running";
  using(var users=Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList")){
   foreach(string sid in users.GetSubKeyNames())using(var key=users.OpenSubKey(sid)){
    string profile=key.GetValue("ProfileImagePath") as string;
    if(!String.IsNullOrEmpty(profile)&&File.Exists(Path.Combine(profile,@"AppData\Roaming\HotelQR Shared POS\pending-work")))return "sync";
   }
  }
  return null;
 }
 static void Install(Release p,string path){
  Check(Hash(path)==p.sha256,"staged installer changed");
  using(var proc=Process.Start(new ProcessStartInfo(path,"/S"){UseShellExecute=false,WorkingDirectory=home})){
   proc.WaitForExit();Check(proc.ExitCode==0,"installation");
  }
  Check(Version()==p.version&&Hash(Path.Combine(install,"HotelQR POS.exe"))==p.app&&
   Hash(Path.Combine(install,@"resources\app.asar"))==p.archive&&Hash(Path.Combine(install,@"resources\HotelQRDevice.exe"))==p.helper,"installed files");
 }
 static void Finish(string status,string id){
  Write(status+" "+id);
  File.WriteAllText(Path.Combine(home,"result"),id+" "+status);
  File.Delete(recovery);File.Delete(active);File.Delete(pending);
 }
 static void Restore(){
  if(Busy())return;
  var plan=Decode<Plan>(File.ReadAllBytes(recovery));
  var p=Verify(plan.recovery,true);
  Install(p,Package(p));Finish("recovered",plan.job);
 }
 static int Cycle(){
  if(File.Exists(recovery)){Restore();return 5;}
  File.Delete(active);
  var result=Path.Combine(home,"result");
  if(File.Exists(result)){
   var r=File.ReadAllText(result).Split(new char[]{' '});
   Poll(r[1],r[0]);File.Delete(result);
  }
  var plan=Poll("check");
  if(plan.target==null){File.Delete(pending);return Math.Max(15,Math.Min(1800,plan.seconds));}
  Check(Regex.IsMatch(plan.job,"^[a-f0-9-]{36}$"),"job");
  var target=Verify(plan.target);var previous=Verify(plan.recovery);
  Check(previous.version==Version()&&target.version!=previous.version,"source version");
  Write("Staging "+target.version);
  try{
   var file=Path.Combine(home,target.sha256+".exe");
   if(!File.Exists(file))Poll("downloading",plan.job,null,0);
   file=Package(target,plan.job);
   if(!File.Exists(Path.Combine(home,previous.sha256+".exe")))Poll("downloading",plan.job,null,100);
   Package(previous);
   foreach(var f in Directory.GetFiles(home,"*.exe")){
    var stem=Path.GetFileNameWithoutExtension(f);
    if(Regex.IsMatch(stem,"^[a-f0-9]{64}$")&&stem!=previous.sha256&&stem!=target.sha256)File.Delete(f);
   }
   if(!File.Exists(pending)||File.ReadAllText(pending)!=target.version)File.WriteAllText(pending,target.version);
   var hold=Blocker();var current=Poll(hold!=null?"waiting":"staged",plan.job,null,100,hold);
   if(current.job!=plan.job||!current.ready||Busy())return 60;
   File.WriteAllText(active,plan.job);
   try {
    if(Busy())return 60;
    current=Poll("installing",plan.job);
    if(current.job!=plan.job||!current.ready||Busy())return 60;
    File.WriteAllBytes(recovery+".tmp",Encode(plan));File.Move(recovery+".tmp",recovery);
    try{Install(target,file);}
    catch(Exception e){Write("Recovery required "+e.GetType().Name);Restore();return 5;}
    Finish(plan.rollback?"rolled_back":"installed",plan.job);
   }finally{if(!File.Exists(recovery))File.Delete(active);}
  }catch(Exception e){
   Write("Staging failed "+Failure(e)+" "+e.GetType().Name+" "+(e is InvalidDataException?e.Message:""));
   if(!File.Exists(recovery))Poll("failed",plan.job,Failure(e));
  }
  return 10;
 }
 readonly ManualResetEvent stopping=new ManualResetEvent(false);
 // A local signal can only request a normal, policy-checked poll.
 static bool Requested(DateTime since){
  try{
   using(var users=Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList")){
    foreach(var name in users.GetSubKeyNames())using(var key=users.OpenSubKey(name)){
     var profile=key.GetValue("ProfileImagePath") as string;
     if(String.IsNullOrEmpty(profile))continue;
     var stamp=File.GetLastWriteTimeUtc(Path.Combine(profile,@"AppData\Roaming\HotelQR Shared POS\check-updates"));
     if(stamp>since && stamp<=DateTime.UtcNow)return true;
    }
   }
  }catch(Exception){/* Scheduled checks are independent of manual requests. */}
  return false;
 }
 bool StopOrWait(int seconds,DateTime since){
  for(int n=0;n<seconds;n+=5){
   if(stopping.WaitOne(TimeSpan.FromSeconds(Math.Min(5,seconds-n))))return true;
   if(Requested(since))break;
  }
  return false;
 }
 protected override void OnStop(){stopping.Set();}
 protected override void OnStart(string[] args){
  ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
  new Thread(()=>{
   int wait=8;
   var since=DateTime.UtcNow;
   while(!StopOrWait(wait,since)){
    since=DateTime.UtcNow;
    try{wait=Cycle();}catch(Exception e){Write("Check failed "+e.GetType().Name+" "+(e is WebException?((WebException)e).Status.ToString():e is MissingMethodException?e.Message:""));wait=60;}
   }
  }){IsBackground=true}.Start();
 }
 public static void Main(){Run(new Updater{ServiceName="HotelQRUpdates"});}
}
