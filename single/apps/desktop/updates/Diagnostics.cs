using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Security.Cryptography.X509Certificates;
using System.Text.RegularExpressions;

// This is the entire structured attempt log. Never include arbitrary strings from
// PowerShell, exceptions, user profiles, HTTP bodies, the registry or update.log.
public sealed class UpdateStep {
 public long utc;
 public string stage,code,file;
 public int value;
}
public sealed class UpdateTrace {
 public string id,job,request,version,outcome;
 public UpdateStep[] events;
}
public partial class Updater {
 const string RootId="62884CD526E0CFE3FC99C813B270424C400E3F4A";
 const string SignerId="6235F68799D2DF62D04D817AFA5A3A306A017D68";
 static List<UpdateStep> steps=new List<UpdateStep>();
 static string stage="check",traceJob=null,requestId=null,package=null;
 static void Step(string code,int value=0){
  if(steps.Count>=64)steps.RemoveAt(0);
  steps.Add(new UpdateStep{utc=DateTimeOffset.UtcNow.ToUnixTimeSeconds(),stage=stage,code=code,file=package,value=value});
 }
 static void Phase(string name,string hash=null){stage=name;package=hash;Step("start");}
 static void BeginTrace(){
  steps.Clear();traceJob=requestId=null;Phase("check");
 }
 static void ErrorStep(Exception e){
  var web=e as WebException;
  var response=web==null?null:web.Response as HttpWebResponse;
  if(web!=null)Step("web",(int)web.Status);
  if(response!=null)Step("http",(int)response.StatusCode);
  Step(Failure(e),e.HResult);
 }
 static void QueueTrace(string outcome){
  try{
   var id=Guid.NewGuid().ToString();
   var trace=new UpdateTrace{id=id,job=traceJob,request=requestId,version=Version(),outcome=outcome,events=steps.ToArray()};
   var name=Path.Combine(home,"trace-"+id+".json");
   File.WriteAllBytes(name+".tmp",Encode(trace));File.Move(name+".tmp",name);
   var files=TraceFiles();
   for(int i=0;i<files.Length;i++)if(i<files.Length-128||files[i].LastWriteTimeUtc<DateTime.UtcNow.AddDays(-30))files[i].Delete();
  }catch(Exception){Write("Diagnostic queue unavailable");}
 }
 static FileInfo[] TraceFiles(){
  var files=new DirectoryInfo(home).GetFiles("trace-*.json");
  Array.Sort(files,(a,b)=>a.LastWriteTimeUtc.CompareTo(b.LastWriteTimeUtc));
  return files;
 }
 static void FlushTraces(){
  FileInfo current=null;
  try{
   int sent=0;
   foreach(var file in TraceFiles()){
    if(file.Length>24576||file.LastWriteTimeUtc<DateTime.UtcNow.AddDays(-30)){file.Delete();continue;}
    if(sent++>=8)break;
    current=file;var req=DeviceRequest("/diagnostics");
    req.Timeout=5000;req.ReadWriteTimeout=5000;
    var data=File.ReadAllBytes(file.FullName);
    req.ContentLength=data.Length;
    using(var output=req.GetRequestStream())output.Write(data,0,data.Length);
    using(var response=(HttpWebResponse)req.GetResponse()){
     if(response.StatusCode!=HttpStatusCode.OK)break;
    }
    file.Delete();
   }
  }catch(WebException e){
   var res=e.Response as HttpWebResponse;
   if(res!=null){using(res){if(res.StatusCode==HttpStatusCode.BadRequest){
    // Drop a rejected schema without blocking later reports.
    try{if(current!=null)current.Delete();}catch(Exception){}
   }}}
  }catch(Exception){Write("Diagnostics pending");}
 }
 static bool Trusted(StoreName store,string thumb){
  using(var s=new X509Store(store,StoreLocation.LocalMachine)){
   s.Open(OpenFlags.ReadOnly|OpenFlags.OpenExistingOnly);
   return s.Certificates.Find(X509FindType.FindByThumbprint,thumb,false).Count>0;
  }
 }
 static void TrustSteps(){
  Step("root",Trusted(StoreName.Root,RootId)?1:0);
  Step("publisherStore",Trusted(StoreName.TrustedPublisher,SignerId)?1:0);
 }
 static void Inspect(string id){
  Guid g;
  if(!Guid.TryParseExact(id,"D",out g))return;
  requestId=id;Phase("diagnostics");
  try{
   TrustSteps();
   var files=new DirectoryInfo(home).GetFiles("*.exe");
   Array.Sort(files,(a,b)=>b.LastWriteTimeUtc.CompareTo(a.LastWriteTimeUtc));
   int count=0;
   foreach(var file in files){
    if(!Regex.IsMatch(file.Name,@"\A[a-f0-9]{64}\.exe\z"))continue;
    if(count++>=2)break;
    Phase("diagnostics",Path.GetFileNameWithoutExtension(file.Name));
    try{
     Check(Hash(file.FullName)==package,"package hash");Step("hash");
     Authenticode(file.FullName);
    }catch(Exception e){ErrorStep(e);}
   }
   if(count==0)Step("noCache");
  }catch(Exception e){ErrorStep(e);}
  QueueTrace("diagnostics");BeginTrace();
 }
 static void Authenticode(string path){
  var file=Path.GetFileName(path);
  Check(Regex.IsMatch(file,@"\A[a-f0-9]{64}\.exe\z") && path==Path.Combine(home,file),"publisher");
  var ps=Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe");
  // Emit only the numeric SignatureStatus and X509ChainStatusFlags.
  string code="$ErrorActionPreference='Stop';try { $s=Get-AuthenticodeSignature -LiteralPath '.\\"+file+"';"+
   "if($s.Status -ne 'Valid'){[Console]::WriteLine([int]$s.Status);if($s.SignerCertificate){"+
   "$c=New-Object Security.Cryptography.X509Certificates.X509Chain;$c.ChainPolicy.UrlRetrievalTimeout=[TimeSpan]::FromSeconds(5);"+
   "$null=$c.Build($s.SignerCertificate);foreach($f in $c.ChainStatus){[Console]::WriteLine([int]$f.Status)}};exit 10};"+
   "if(!$s.TimeStamperCertificate){exit 11};"+
   "if([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($s.SignerCertificate.RawData)).Replace('-','') -ne '"+Publisher+"'){exit 12};"+
   "exit 0 } catch {exit 13}";
  using(var proc=Process.Start(new ProcessStartInfo(ps,"-NoLogo -NoProfile -NonInteractive -Command \""+code+"\""){UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,WorkingDirectory=home})){
   var output=proc.StandardOutput.ReadToEndAsync();
   if(!proc.WaitForExit(90000)){proc.Kill();Step("timeout");Check(false,"publisher");}
   int result=proc.ExitCode;
   if(result!=0){
    if(output.Wait(1000)){
     int n;bool first=true;
     foreach(var line in output.Result.Split('\n'))if(Int32.TryParse(line,out n)){Step(first?"signature":"chain",n);first=false;}
    }
    Step(result==11?"missingTimestamp":result==12?"unexpectedSigner":"powershell",result);
    Write("Publisher check "+file.Substring(0,8)+" exit "+result);
    TrustSteps();Check(false,"publisher");
   }
   Step("verified");
  }
 }
}
