package com.hotelqr.staffnative

import com.sunmi.peripheral.printer.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import android.annotation.SuppressLint
import android.app.Activity
import android.app.job.*
import android.app.ActivityManager
import android.app.AlertDialog
import android.app.PendingIntent
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import java.io.ByteArrayOutputStream
import android.graphics.pdf.PdfRenderer
import android.hardware.usb.*
import android.net.Uri
import android.os.Bundle
import android.os.CancellationSignal
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import java.io.FileInputStream
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.Settings
import android.util.Base64
import android.widget.EditText
import android.widget.Toast
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import java.io.File
import java.net.InetSocketAddress
import java.net.Socket
import java.util.UUID
import java.util.concurrent.Executors

class HotelPackage: ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext):List<NativeModule> = listOf(HotelPrinter(context),StaffCredentials(context))
  override fun createViewManagers(context: ReactApplicationContext):List<ViewManager<*,*>> = emptyList()
}

// Jobs never receive credentials or order payloads. Only the current authenticated
// React host may open the encrypted outbox. After process loss, prompt for sign-in.
class QueueWorker:JobService(){
  companion object{
    const val ID=15406
    var sink:java.lang.ref.WeakReference<ReactApplicationContext>?=null
    var active:QueueWorker?=null
  }
  private val main=android.os.Handler(android.os.Looper.getMainLooper())
  private var running:JobParameters?=null
  override fun onStartJob(params:JobParameters):Boolean{
    val host=sink?.get()
    if(host==null || !host.hasActiveReactInstance()){
      runCatching{
        val mgr=getSystemService(android.app.NotificationManager::class.java)?:return false
        if(Build.VERSION.SDK_INT>=26)mgr.createNotificationChannel(android.app.NotificationChannel("sync","Sync reminders",android.app.NotificationManager.IMPORTANCE_DEFAULT))
        val launch=packageManager.getLaunchIntentForPackage(packageName)?:return false
        val tap=PendingIntent.getActivity(this,ID,launch,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder=if(Build.VERSION.SDK_INT>=26)android.app.Notification.Builder(this,"sync") else android.app.Notification.Builder(this)
        mgr.notify(ID,builder.setSmallIcon(applicationInfo.icon).setContentTitle("HotelQR Staff").setContentText("Sign in to review pending work").setAutoCancel(true).setContentIntent(tap).build())
      }
      return false
    }
    active=this;running=params
    main.postDelayed({finish(true)},60000)
    runCatching{host.getJSModule(com.facebook.react.modules.core.DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("staffQueueWake",null)}
    return true
  }
  fun finish(retry:Boolean){
    val p=running?:return
    clear();jobFinished(p,retry)
  }
  private fun clear(){main.removeCallbacksAndMessages(null);active=null;running=null}
  override fun onStopJob(params:JobParameters):Boolean{clear();return true}
}

@SuppressLint("MissingPermission")
class HotelPrinter(private val ctx:ReactApplicationContext): ReactContextBaseJavaModule(ctx) {
  override fun getName() = "HotelPrinter"
  private var customer:android.app.Presentation?=null
  private var customerText:android.widget.TextView?=null
  private var customerTotal:android.widget.TextView?=null
  private fun dismissCustomer(){
    runCatching{customer?.dismiss()}
    customer=null;customerText=null;customerTotal=null
  }
  @ReactMethod fun hideDisplay(){UiThreadUtil.runOnUiThread{dismissCustomer()}}
  @ReactMethod fun customerDisplay(lines:String,total:String,promise:Promise){
    UiThreadUtil.runOnUiThread {
      try{
        val activity=ctx.currentActivity?:throw IllegalStateException()
        val screen=(activity.getSystemService(android.content.Context.DISPLAY_SERVICE) as android.hardware.display.DisplayManager).getDisplays(android.hardware.display.DisplayManager.DISPLAY_CATEGORY_PRESENTATION).firstOrNull()?:throw IllegalStateException()
        if(customer?.isShowing!=true || customer?.display?.displayId!=screen.displayId){
          dismissCustomer()
          val dialog=android.app.Presentation(activity,screen)
          val c=dialog.context
          val box=android.widget.LinearLayout(c).apply{orientation=android.widget.LinearLayout.VERTICAL;setPadding(44,36,44,36);setBackgroundColor(0xff123b34.toInt())}
          val text=android.widget.TextView(c).apply{setTextColor(0xffffffff.toInt());textSize=24f;setLineSpacing(10f,1f)}
          val scroll=android.widget.ScrollView(c).apply{addView(text)}
          val amount=android.widget.TextView(c).apply{setTextColor(0xfff7da92.toInt());textSize=42f;gravity=android.view.Gravity.END}
          box.addView(scroll,android.widget.LinearLayout.LayoutParams(-1,0,1f));box.addView(amount)
          dialog.setContentView(box);dialog.show()
          customer=dialog;customerText=text;customerTotal=amount
        }
        customerText?.text=lines;customerTotal?.text=total
        promise.resolve(true)
      }catch(e:Exception){dismissCustomer();promise.resolve(false)}
    }
  }
  @ReactMethod fun queueWake(needed:Boolean){
    UiThreadUtil.runOnUiThread{
      val scheduler=ctx.getSystemService(JobScheduler::class.java)?:return@runOnUiThread
      runCatching{
        if(!needed){
          scheduler.cancel(QueueWorker.ID)
          ctx.getSystemService(android.app.NotificationManager::class.java)?.cancel(QueueWorker.ID)
        }else if(scheduler.getPendingJob(QueueWorker.ID)==null && QueueWorker.active==null){
          QueueWorker.sink=java.lang.ref.WeakReference(ctx)
          scheduler.schedule(JobInfo.Builder(QueueWorker.ID,android.content.ComponentName(ctx,QueueWorker::class.java))
            .setPersisted(true).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setMinimumLatency(15000).setBackoffCriteria(30000,JobInfo.BACKOFF_POLICY_EXPONENTIAL).build())
        }
      }
    }
  }
  @ReactMethod fun queueFinished(retry:Boolean){UiThreadUtil.runOnUiThread{QueueWorker.active?.finish(retry)}}
  private val strings = ctx.getSharedPreferences("staffStrings", Context.MODE_PRIVATE)
  @ReactMethod fun translations(payload:String) {
    val data=org.json.JSONObject(payload)
    val edit=strings.edit().clear()
    data.keys().forEach { key -> edit.putString(key,data.getString(key)) }
    edit.apply()
  }
  private fun tr(text:String):String {
    strings.getString(text,null)?.let{return it}
    return text.split(" · ").joinToString(" · ") { part ->
      if (part.endsWith(" dots")) part.removeSuffix("dots")+strings.getString("dots","dots")
      else strings.getString(part,part)?:part
    }
  }
  private var tonePlayer:android.media.MediaPlayer?=null
  @ReactMethod fun pickShift(local:String,promise:Promise) {
    UiThreadUtil.runOnUiThread {
      val a=ctx.currentActivity
      if(a==null || a.isFinishing){promise.resolve(null);return@runOnUiThread}
      val parts=local.split("-"," ",":").mapNotNull{it.toIntOrNull()}
      if(parts.size!=5){promise.resolve(null);return@runOnUiThread}
      runCatching{
        android.app.DatePickerDialog(a,{_,year,month,day->
          if(a.isFinishing)promise.resolve(null)
          else runCatching{
            android.app.TimePickerDialog(a,{_,h,m->
              promise.resolve(String.format(java.util.Locale.ROOT,"%04d-%02d-%02d %02d:%02d",year,month+1,day,h,m))
            },parts[3],parts[4],true).apply{setOnCancelListener{promise.resolve(null)};show()}
          }.onFailure{promise.resolve(null)}
        },parts[0],parts[1]-1,parts[2]).apply{setOnCancelListener{promise.resolve(null)};show()}
      }.onFailure{promise.resolve(null)}
    }
  }
  @ReactMethod fun playTone(index:Int,level:Double) {
    if(index !in 1..40) return
    android.os.Handler(android.os.Looper.getMainLooper()).post {
      tonePlayer?.release()
      val player=android.media.MediaPlayer()
      tonePlayer=player
      try {
        val volume=level.coerceIn(0.05,1.0).toFloat()
        player.setVolume(volume,volume)
        player.setAudioAttributes(android.media.AudioAttributes.Builder()
          .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION_EVENT)
          .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
        ctx.assets.openFd("tones/$index.wav").use { file->
          player.setDataSource(file.fileDescriptor,file.startOffset,file.length)
        }
        player.setOnPreparedListener { if(tonePlayer===it) it.start() }
        player.setOnCompletionListener { if(tonePlayer===it){tonePlayer=null;it.release()} }
        player.setOnErrorListener { p,_,_-> if(tonePlayer===p){tonePlayer=null;p.release()};true }
        player.prepareAsync()
      } catch(_:Exception){player.release();tonePlayer=null}
    }
  }
  // The job carries its own immutable route. A different outlet can be selected
  // while a PDF is being prepared or while the print dialog is still open.
  private fun profile(role:String):android.content.SharedPreferences {
    val fields=role.split('|')
    val prefix="staff.printers."+fields[0]+"."+fields.getOrElse(1){"unassigned"}
    val managed=fields.size==6 || fields.size==10
    val prefs=ctx.getSharedPreferences(prefix+if(managed) ".managed" else "",Context.MODE_PRIVATE)
    if(managed){
      val width=when(fields[4]){"58"->384;"76"->512;else->576}
      if(prefs.getString("policy",null)!=role)
        prefs.edit().clear().putString("policy",role).putInt("width",width)
          .putBoolean("xp80",fields[4]=="xp80").putBoolean("silent",fields[5]=="true")
          .putString("address",if(fields[2].first().isDigit()) "lan:"+fields[2] else fields[2])
          .putString("backup",if(fields[3].isBlank()) "" else if(fields[3].first().isDigit()) "lan:"+fields[3] else fields[3])
          .apply {
            if(fields.size==10){
              putInt("dots",fields[6].toInt().coerceIn(320,width))
              putInt("weight",fields[7].toInt().coerceIn(110,210))
              putInt("feed",fields[8].toInt().coerceIn(1,10))
              putBoolean("cut",fields[9]=="true")
            }
          }.apply()
    }
    return prefs
  }
  private fun sunmi(job:(SunmiPrinterService)->Unit) {
    val sdk=InnerPrinterManager.getInstance()
    val ready=CountDownLatch(1)
    var service:SunmiPrinterService?=null
    val callback=object:InnerPrinterCallback(){
      override fun onConnected(printer:SunmiPrinterService){service=printer;ready.countDown()}
      override fun onDisconnected(){service=null;ready.countDown()}
    }
    check(sdk.bindService(ctx,callback))
    try {
      check(ready.await(5,TimeUnit.SECONDS))
      val printer=requireNotNull(service)
      check(sdk.hasPrinter(printer) && printer.updatePrinterState()==1)
      job(printer)
    }finally{runCatching{sdk.unBindService(ctx,callback)}}
  }
  @ReactMethod fun requestPin(){UiThreadUtil.runOnUiThread {
    val a=ctx.currentActivity ?: return@runOnUiThread
    runCatching{if(a.getSystemService(ActivityManager::class.java)?.lockTaskModeState==ActivityManager.LOCK_TASK_MODE_NONE)a.startLockTask()}
      .onFailure{toast("Enable app pinning or contact the device administrator.")}
  }}
  @ReactMethod fun automaticReady(role:String,promise:Promise) {
    val prefs=profile(role)
    promise.resolve(prefs.getBoolean("silent",false) && qualified(prefs,false) &&
      (prefs.getString("backup","").isNullOrBlank() || qualified(prefs,true)))
  }
  @ReactMethod fun rollWidth(role:String,promise:Promise) {
    val prefs=profile(role)
    val width=when(prefs.getInt("width",384)){512->76;576->80;else->58}
    promise.resolve(if(prefs.getString("address","").isNullOrEmpty()) 0 else width)
  }
  private class PrinterBlocked(message:String):Exception(message)
  private fun deviceState(socket:Socket):String {
    // Older clones may accept raster data but never answer a real-time status request.
    return runCatching {
      fun read(code:Int):Int{
        socket.getOutputStream().write(byteArrayOf(16,4,code.toByte()))
        val b=socket.getInputStream().read()
        check(b>=0 && (b and 0x93)==0x12)
        return b
      }
      val offline=read(1) and 8 != 0
      val reason=if(offline) read(2) else 0
      when {
        reason and 4 != 0 -> "Cover open"
        reason and 32 != 0 || read(4) and 96 != 0 -> "Paper out"
        offline -> "Offline · check cover and paper"
        else -> "Online"
      }
    }.getOrDefault("Connected · status unavailable")
  }
  @ReactMethod fun hardwareIds(role:String,promise:Promise) {
    val p=profile(role)
    val ids=mutableListOf<String>()
    runCatching{bluetooth?.bondedDevices?.forEach { b->ids.add("bt:"+b.address)}}
    usb?.deviceList?.values?.filter{interfaceFor(it)!=null}?.forEach{ids.add(usbId(it))}
    promise.resolve(Arguments.createMap().apply{
      putString("primary",p.getString("address","").orEmpty().removePrefix("lan:"))
      putString("backup",p.getString("backup","").orEmpty().removePrefix("lan:"))
      putBoolean("verified",qualified(p,false))
      putBoolean("backupVerified",qualified(p,true))
      putInt("density",p.getInt("weight",165))
      putInt("feed",p.getInt("primaryFeed",p.getInt("feed",3)))
      putInt("backupFeed",p.getInt("secondaryFeed",p.getInt("feed",3)))
      putInt("backupDensity",p.getInt("secondaryweight",165))
      putBoolean("cut",p.getBoolean("cut",true))
      putBoolean("backupCut",p.getBoolean("secondarycut",true))
      putInt("backupDots",p.getInt("secondarydots",p.getInt("width",384)))
      putString("ids",ids.joinToString(" · "))
    })
  }
  @ReactMethod fun checkBackup(role:String,promise:Promise) {
    val backup=profile(role).getString("backup","").orEmpty()
    worker.execute{
      if(backup.isBlank())promise.resolve("No backup")
      else promise.resolve(statusFor(backup))
    }
  }
  private fun statusFor(target:String):String = synchronized(deviceLock(target)){ probeDevice(target) }
  private fun probeDevice(target:String):String {
      return runCatching {
        when {
          target=="sunmi" -> { sunmi{}; "SUNMI · Online" }
          target.startsWith("lan:") -> Socket().use { socket ->
            socket.soTimeout=750
            socket.connect(InetSocketAddress(target.split(':')[1],target.substringAfterLast(':').toInt()),2500)
            deviceState(socket)
          }
          target.startsWith("usb:") -> usb?.deviceList?.values?.singleOrNull{matchesUsb(it,target)}?.let {if(usb?.hasPermission(it)==true)"USB attached" else "USB permission required"} ?: "USB disconnected or ambiguous"
          target.startsWith("bt:") -> if(bluetooth?.bondedDevices?.any{it.address==target.substringAfter(':')}==true) "Bluetooth paired · print a test" else "Check pairing"
          else -> "System dialog"
        }
      }.getOrDefault("Check connection")
  }
  @ReactMethod fun printerStatus(role:String,promise:Promise) {
    val target=profile(role).getString("address","").orEmpty()
    worker.execute {
      val state=statusFor(target)
      val prefs=profile(role)
      val paper=when(prefs.getInt("width",384)){512->76;576->80;else->58}
      val model=if(prefs.getBoolean("xp80",false)) "Xprinter XP-80" else "ESC/POS"
      val dots=prefs.getInt("dots",prefs.getInt("width",384))
      val mode=if(prefs.getBoolean("silent",false) && qualified(prefs,false) && (prefs.getString("backup","").isNullOrBlank() || qualified(prefs,true))) "Silent" else "Confirm"
      promise.resolve(if(target.isEmpty()) state else "$state · $model · $paper mm · $dots dots · $mode")
    }
  }
  @Suppress("DEPRECATION")
  private fun discover(a:Activity,role:String){
    val nsd=a.getSystemService(android.net.nsd.NsdManager::class.java)?:run{ toast("Printer discovery unavailable");return }
    val addresses=linkedSetOf<String>()
    val pending=java.util.ArrayDeque<android.net.nsd.NsdServiceInfo>()
    val ui=android.os.Handler(a.mainLooper)
    var done=false
    var busy=false
    fun resolveNext(){
      if(done || busy || pending.isEmpty())return
      busy=true
      runCatching { nsd.resolveService(pending.removeFirst(),object:android.net.nsd.NsdManager.ResolveListener{
        override fun onResolveFailed(info:android.net.nsd.NsdServiceInfo,code:Int){ui.post{busy=false;resolveNext()}}
        override fun onServiceResolved(info:android.net.nsd.NsdServiceInfo){ui.post{
          val ip=info.host
          if(ip is java.net.Inet4Address && ip.isSiteLocalAddress && info.port in 1..65535)
            addresses.add(ip.hostAddress+":"+info.port)
          busy=false;resolveNext()
        }}
      }) }.onFailure {busy=false}
    }
    val listener=object:android.net.nsd.NsdManager.DiscoveryListener{
      override fun onServiceFound(info:android.net.nsd.NsdServiceInfo){ui.post{if(!done && pending.size<30){pending.add(info);resolveNext()}}}
      override fun onServiceLost(info:android.net.nsd.NsdServiceInfo){}
      override fun onDiscoveryStarted(type:String){}
      override fun onDiscoveryStopped(type:String){}
      override fun onStartDiscoveryFailed(type:String,code:Int){}
      override fun onStopDiscoveryFailed(type:String,code:Int){}
    }
    nsd.discoverServices("_pdl-datastream._tcp.",android.net.nsd.NsdManager.PROTOCOL_DNS_SD,listener)
    toast("Looking for nearby network printers…")
    ui.postDelayed({
      done=true
      runCatching{nsd.stopServiceDiscovery(listener)}
      if(!a.isDestroyed && !a.isFinishing && a===ctx.currentActivity){
        val items=addresses.toTypedArray()
        if(items.isEmpty())toast("No advertised printers found. Enter the IP manually.")
        else AlertDialog.Builder(a).setTitle(tr("Network printers")+" · "+tr(role.substringBefore('|').replaceFirstChar{it.uppercase()}))
          .setItems(items){_,i->choose(a,"lan:"+items[i],role)}.setNegativeButton(tr("Cancel"),null).show()
      }
    },4500)
  }
  private val worker = Executors.newSingleThreadExecutor()
  private val usb get() = ctx.getSystemService(UsbManager::class.java)
  private val bluetooth get() = ctx.getSystemService(BluetoothManager::class.java)?.adapter

  private fun toast(text:String) = UiThreadUtil.runOnUiThread { Toast.makeText(ctx,tr(text),Toast.LENGTH_LONG).show() }

  // The host removes the listener on lock, logout and rotation.
  private var keyView:android.view.View?=null
  private var listener:android.view.View.OnUnhandledKeyEventListener?=null
  @ReactMethod fun workstation(enabled:Boolean, awake:Boolean) {UiThreadUtil.runOnUiThread {
    val window=ctx.currentActivity?.window ?: return@runOnUiThread
    if(!enabled)dismissCustomer()
    if(awake && enabled) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    else window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    if(Build.VERSION.SDK_INT>=28){
      listener?.let{ keyView?.removeOnUnhandledKeyEventListener(it) }
      keyView=null
      listener=null
      if(enabled){
        val hook=android.view.View.OnUnhandledKeyEventListener { _,e->
          val key=e.keyCode-android.view.KeyEvent.KEYCODE_F1+1
          if(key !in listOf(1,2,3,4,5,6,7,8,9,10,11,12)) false else {
            if(e.action==android.view.KeyEvent.ACTION_DOWN && e.repeatCount==0 && ctx.hasActiveReactInstance())
              ctx.getJSModule(com.facebook.react.modules.core.DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("staffShortcut",key)
            true
          }
        }
        listener=hook
        keyView=window.decorView
        window.decorView.addOnUnhandledKeyEventListener(hook)
      }
    }
  }}
  private val downloads=Executors.newSingleThreadExecutor()
  // A separate device-owner process survives replacement of the staff package.
  private val manager="com.hotelqr.station"
  private fun managed()=Build.VERSION.SDK_INT>=29 &&
    ctx.getSystemService(android.app.admin.DevicePolicyManager::class.java)?.isDeviceOwnerApp(manager)==true &&
    ctx.packageManager.getPackageInfo(manager,0).longVersionCode>=2 &&
    ctx.packageManager.checkSignatures(ctx.packageName,manager)==android.content.pm.PackageManager.SIGNATURE_MATCH

  @ReactMethod fun stationReport(pending:Boolean,printing:Boolean,shift:Boolean,alerts:Boolean,routes:Int) {
    runCatching {
      val pkg="com.hotelqr.station"
      if(ctx.packageManager.checkSignatures(ctx.packageName,pkg)==android.content.pm.PackageManager.SIGNATURE_MATCH){
        ctx.sendBroadcast(Intent().setClassName(pkg,pkg+".Maintenance\$Snapshot").putExtra("pending",pending)
          .putExtra("printing",printing).putExtra("shift",shift).putExtra("alerts",alerts).putExtra("routes",routes))
      }
    }
  }
  @ReactMethod fun reportStartup(){
    runCatching { if(managed())ctx.sendBroadcast(Intent().setClassName(manager,manager+".Healthy").putExtra("version",ctx.packageManager.getPackageInfo(ctx.packageName,0).versionName)) }
  }

  private val pendingInstall=java.util.concurrent.ConcurrentHashMap<String,android.os.ResultReceiver>()
  @ReactMethod fun confirmInstall(id:String,approve:Boolean,promise:Promise){
    val receiver=pendingInstall.remove(id)
    if(receiver==null){promise.resolve(false);return}
    receiver.send(if(approve)1 else 0,null)
    promise.resolve(true)
  }
  @ReactMethod fun handoff(target:String,sha:String,promise:Promise)=sendPackage(target,sha,null,promise)
  @ReactMethod fun stageRescue(forVersion:String,target:String,sha:String,promise:Promise)=sendPackage(target,sha,forVersion,promise)
  private fun sendPackage(target:String,sha:String,forVersion:String?,promise:Promise){
    try{
      check(managed())
      val cache=ctx.getSharedPreferences("maintenance",Context.MODE_PRIVATE)
      check(cache.getString("release",null)==target+sha)
      val uri=Uri.parse(requireNotNull(cache.getString("uri",null)))
      check(uri.authority=="media")
      if(forVersion!=null)check(ctx.packageManager.getPackageInfo(manager,0).longVersionCode>=3)
      val launch=Intent("com.hotelqr.station.UPDATE").putExtra("rescueFor",forVersion).setClassName(manager,manager+".Install")
          .setData(uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          .putExtra("target",target).putExtra("sha",sha)
      val handler=android.os.Handler(android.os.Looper.getMainLooper())
      val done=java.util.concurrent.atomic.AtomicBoolean()
      val ready=object:android.os.ResultReceiver(handler){
        override fun onReceiveResult(code:Int,data:Bundle?){
          if(!done.compareAndSet(false,true))return
          if(forVersion!=null && code==2){
            runCatching{ctx.contentResolver.delete(uri,null,null)}
            promise.resolve(true)
            return
          }
          val confirm=data?.getParcelable<android.os.ResultReceiver>("confirm")
          if(code!=1 || confirm==null){promise.reject("INSTALL","Station not ready");return}
          val id=java.util.UUID.randomUUID().toString()
          pendingInstall[id]=confirm
          handler.postDelayed({pendingInstall.remove(id)},14000)
          promise.resolve(id)
        }
      }
      launch.putExtra("ready",ready)
      checkNotNull(ctx.startForegroundService(launch))
      handler.postDelayed({if(done.compareAndSet(false,true))promise.reject("INSTALL","Station timed out")},90000)
    }catch(e:Exception){promise.reject("INSTALL","Managed installer unavailable",e)}
  }
  @ReactMethod fun stageRelease(url:String,expected:String,target:String,promise:Promise) {
    downloads.execute {
      val file=File(ctx.cacheDir,"staff-update.apk")
      try {
        require(Build.VERSION.SDK_INT>=29 && expected.matches(Regex("[0-9a-f]{64}")))
        val conn=java.net.URL(url).openConnection() as javax.net.ssl.HttpsURLConnection
        conn.instanceFollowRedirects=false
        conn.connectTimeout=10000
        conn.readTimeout=30000
        val digest=java.security.MessageDigest.getInstance("SHA-256")
        try {
          check(conn.responseCode==200)
          val size=conn.contentLengthLong
          require(size in 1..209715200 && ctx.filesDir.usableSpace>size*3)
          conn.inputStream.use{input->file.outputStream().use{output->
            val buf=ByteArray(65536)
            var last=-1
            var count=0L
            while(true){
              val n=input.read(buf)
              if(n<0)break
              count+=n
              require(count<=size)
              output.write(buf,0,n)
              digest.update(buf,0,n)
              val percent=(100*count/size).toInt()
              if(last!=percent && ctx.hasActiveReactInstance()) {
                last=percent
                ctx.getJSModule(com.facebook.react.modules.core.DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("staffDownload",percent)
              }
            }
            check(count==size)
          }}
        }finally{conn.disconnect()}
        check(digest.digest().joinToString(""){"%02x".format(it)}==expected)
        val pm=ctx.packageManager
        val flags=android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES
        val pkg=requireNotNull(pm.getPackageArchiveInfo(file.absolutePath,flags))
        val current=pm.getPackageInfo(ctx.packageName,flags)
        check(pkg.packageName==current.packageName && pkg.versionName==target && pkg.longVersionCode>current.longVersionCode)
        check(requireNotNull(pkg.signingInfo).apkContentsSigners.toSet()==requireNotNull(current.signingInfo).apkContentsSigners.toSet())
        val resolver=ctx.contentResolver
        val data=android.content.ContentValues().apply{
          put("_display_name","HotelQR-Staff-"+target+".apk")
          put("mime_type","application/vnd.android.package-archive")
          put("is_pending",1)
        }
        val uri=requireNotNull(resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI,data))
        try{
          requireNotNull(resolver.openOutputStream(uri)).use{out->file.inputStream().use{it.copyTo(out)}}
          data.clear(); data.put("is_pending",0)
          check(resolver.update(uri,data,null,null)>0)
          ctx.getSharedPreferences("maintenance",Context.MODE_PRIVATE).edit()
            .putString("release",target+expected).putString("uri",uri.toString()).apply()
        }catch(e:Exception){resolver.delete(uri,null,null);throw e}
        promise.resolve(true)
      }catch(e:Exception){promise.reject("UPDATE","Package download or verification failed. Check free space, release URL and signer.",e)}
      finally{file.delete()}
    }
  }
  @ReactMethod fun diagnostics(promise:Promise) {
    val state=Arguments.createMap()
    state.putBoolean("managed",runCatching{managed()}.getOrDefault(false))
    state.putInt("batteryPct",ctx.getSystemService(android.os.BatteryManager::class.java)?.getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1)
    val notifications=ctx.getSystemService(android.app.NotificationManager::class.java)
    state.putBoolean("notifications",notifications?.areNotificationsEnabled()==true)
    if(Build.VERSION.SDK_INT>=26){
      val channels=notifications?.notificationChannels.orEmpty()
      state.putInt("channels",channels.size)
      state.putString("channelDetail",channels.filter{it.importance<android.app.NotificationManager.IMPORTANCE_DEFAULT || it.sound==null}.joinToString(" · "){it.name.toString()})
      state.putBoolean("unrestricted",ctx.getSystemService(android.os.PowerManager::class.java)?.isIgnoringBatteryOptimizations(ctx.packageName)==true)
      state.putInt("blocked",channels.count{it.importance==android.app.NotificationManager.IMPORTANCE_NONE})
      state.putInt("silent",channels.count{it.sound==null || it.importance<android.app.NotificationManager.IMPORTANCE_DEFAULT})
    }
    state.putBoolean("powerSave",ctx.getSystemService(android.os.PowerManager::class.java)?.isPowerSaveMode==true)
    state.putBoolean("camera",ctx.packageManager.hasSystemFeature("android.hardware.camera.any"))
    state.putInt("usbDevices",ctx.getSystemService(android.hardware.usb.UsbManager::class.java)?.deviceList?.size ?: 0)
    state.putDouble("freeMB",ctx.filesDir.usableSpace/1048576.0)
    if(Build.VERSION.SDK_INT>=30)runCatching{
      val info=ctx.getSystemService(ActivityManager::class.java)?.getHistoricalProcessExitReasons(ctx.packageName,0,1)?.firstOrNull()
      if(info!=null){
        state.putString("exit",when(info.reason){
          3->"memory"
          4,5,6->"runtime"
          else->"normal"
        })
        state.putDouble("at",info.timestamp.toDouble())
      }
    }
    promise.resolve(state)
  }
  @ReactMethod fun alertSettings(kind:String,promise:Promise){UiThreadUtil.runOnUiThread{
    runCatching{
      require(kind in setOf("placed","ready","payment","supervisor","sync"))
      val settings=if(Build.VERSION.SDK_INT>=26 && ctx.getSystemService(android.app.NotificationManager::class.java)?.getNotificationChannel(kind)!=null)
        android.content.Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
          .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,ctx.packageName)
          .putExtra(android.provider.Settings.EXTRA_CHANNEL_ID,kind)
        else android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,android.net.Uri.parse("package:"+ctx.packageName))
      ctx.startActivity(settings.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
    }.onSuccess{promise.resolve(true)}.onFailure{promise.reject("SETTINGS","Open notification settings on the phone.",it)}
  }}
  // Android owns the channel selection. Expose a named WAV without modifying user choices.
  @ReactMethod fun installTone(number:Int,promise:Promise){worker.execute{
    runCatching{
      require(number in 1..40 && Build.VERSION.SDK_INT>=29)
      val resolver=ctx.contentResolver
      val audio=android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
      val name="HotelQR-"+number.toString().padStart(2,'0')+".wav"
      val dir=android.os.Environment.DIRECTORY_NOTIFICATIONS+"/HotelQR/"
      val existing=resolver.query(audio,arrayOf("_id"),"_display_name=? AND relative_path=? AND owner_package_name=?",arrayOf(name,dir,ctx.packageName),null)?.use{ it.moveToFirst() }?:false
      if(!existing){
        val row=android.content.ContentValues().apply{
          put("_display_name",name);put("mime_type","audio/wav");put("relative_path",dir)
          put("is_notification",1);put("is_music",0);put("is_pending",1)
        }
        val uri=requireNotNull(resolver.insert(audio,row))
        try{
          ctx.assets.open("tones/"+number+".wav").use{input->requireNotNull(resolver.openOutputStream(uri)).use{out->input.copyTo(out)}}
          check(resolver.update(uri,android.content.ContentValues().apply{put("is_pending",0)},null,null)==1)
        }catch(e:Exception){resolver.delete(uri,null,null);throw e}
      }
      name
    }.onSuccess{promise.resolve(it)}.onFailure{promise.reject("SOUND","Could not save this tone. Check Android settings.",it)}
  }}
  @ReactMethod fun restoreManagedStation(){UiThreadUtil.runOnUiThread {
    val a=ctx.currentActivity?:return@runOnUiThread
    val policy=ctx.getSystemService(android.app.admin.DevicePolicyManager::class.java)
    // Only an enterprise policy can opt a station in to automatic lock task.
    if(policy?.isLockTaskPermitted(ctx.packageName)==true &&
      a.getSystemService(ActivityManager::class.java)?.lockTaskModeState==ActivityManager.LOCK_TASK_MODE_NONE)
      runCatching{a.startLockTask()}.onFailure{toast("Check the station policy.")}
  }}
  @ReactMethod fun kiosk() {UiThreadUtil.runOnUiThread {
    val a = ctx.currentActivity ?: return@runOnUiThread
    if(ctx.getSystemService(android.app.admin.DevicePolicyManager::class.java)?.isLockTaskPermitted(ctx.packageName)==true){
      toast("Managed kiosk. Contact the device administrator.");return@runOnUiThread
    }
    runCatching {
      if (a.getSystemService(ActivityManager::class.java)?.lockTaskModeState == ActivityManager.LOCK_TASK_MODE_NONE)
        a.startLockTask() else a.stopLockTask()
    }.onFailure { toast("Enable app pinning or contact the device administrator.") }
  }

  }
  private fun profileKey(p:android.content.SharedPreferences,backup:Boolean,dots:Int,weight:Int,cut:Boolean,feed:Int):String =
    listOf(p.getString("policy",""),p.getString(if(backup)"backup" else "address",""),p.getInt("width",384),
      p.getBoolean("xp80",false),feed,dots,weight,cut,"24").joinToString("|")
  private fun qualified(p:android.content.SharedPreferences,backup:Boolean):Boolean{
    val k=if(backup)"secondary" else ""
    val key=profileKey(p,backup,p.getInt(k+"dots",p.getInt("width",384)),p.getInt(k+"weight",165),p.getBoolean(k+"cut",true),p.getInt(if(backup)"secondaryFeed" else "primaryFeed",p.getInt("feed",3)))
    return p.getString(k+"approved","")==key && System.currentTimeMillis()-p.getLong(k+"checked",0) in 0L..28799999L
  }
  @ReactMethod fun calibrate(role:String,standby:Boolean,dots:Int,weight:Int,cut:Boolean,feed:Int,promise:Promise){
    val p=profile(role)
    val width=p.getInt("width",384)
    val target=p.getString(if(standby)"backup" else "address","").orEmpty()
    if(target.isEmpty() || dots !in 320..width || dots%8!=0 || weight !in 110..210 || feed !in 1..10){
      promise.reject("CALIBRATION","Check printer and roll width");return
    }
    val sample=profileKey(p,standby,dots,weight,cut,feed)
    worker.execute{
      try{
        connect(target){send->
          send(("\u001b@\u001bJ\u0018HotelQR calibration\n"+role.substringBefore('|')+" "+(if(standby)"backup" else "primary")+"\n"+dots+" dots / "+weight+"\n").toByteArray())
          val cols=dots/8
          val guide=ByteArray(8+cols*72)
          byteArrayOf(29,118,48,0,cols.toByte(),0,72,0).copyInto(guide)
          for(y in 0..71)for(x in 0 until cols){
            val on=y<2||y>69||x==0||x==cols-1||(y<22 && x%5==0)||(y in 26..64 && 255*x/cols<weight)
            if(on)guide[8+y*cols+x]=(-1).toByte()
          }
          send(guide);send("\nBoth edges visible?".toByteArray());send(ByteArray(feed){10})
          if(cut)send(byteArrayOf(29,86,65,3))
        }
        check(sample==profileKey(p,standby,dots,weight,cut,feed))
        val k=if(standby)"secondary" else ""
        p.edit().putString(k+"sample",sample).putLong(k+"tested",System.currentTimeMillis()).apply()
        promise.resolve(target)
      }catch(e:Exception){promise.reject("TEST_FAILED","Test failed. Check paper and route.")}
    }
  }
  @ReactMethod fun applyCalibration(role:String,standby:Boolean,target:String,dots:Int,weight:Int,cut:Boolean,feed:Int,promise:Promise){
    val p=profile(role)
    val k=if(standby)"secondary" else ""
    val sample=profileKey(p,standby,dots,weight,cut,feed)
    if(target.isBlank() || target!=p.getString(if(standby)"backup" else "address","") ||
       p.getString(k+"sample","")!=sample || System.currentTimeMillis()-p.getLong(k+"tested",0) !in 0L..600000L){
      promise.reject("CHANGED","Test the selected printer again.");return
    }
    p.edit().putInt(k+"dots",dots).putInt(k+"weight",weight).putBoolean(k+"cut",cut)
      .putInt(if(standby)"secondaryFeed" else "primaryFeed",feed).remove(k+"sample").putString(k+"approved",sample).putLong(k+"checked",System.currentTimeMillis()).apply()
    promise.resolve(true)
  }
  @ReactMethod fun settings() = settingsFor("receipt")
  @ReactMethod fun settingsFor(role:String) {UiThreadUtil.runOnUiThread {
    val prefs=profile(role)
    val address=prefs.getString("address","").orEmpty()
    val a = ctx.currentActivity ?: return@runOnUiThread
    val entries = mutableListOf<Pair<String,()->Unit>>()
    if(prefs.contains("policy")){
      if((address.startsWith("bt:") || prefs.getString("backup","").orEmpty().startsWith("bt:")) && Build.VERSION.SDK_INT>=31 && ctx.checkSelfPermission("android.permission.BLUETOOTH_CONNECT")!=0)
        entries.add("Allow Bluetooth" to { a.requestPermissions(arrayOf("android.permission.BLUETOOTH_CONNECT"),831) })
      for(target in listOf(address,prefs.getString("backup","").orEmpty())) if(target.startsWith("usb:"))usb?.let { u -> u.deviceList.values.singleOrNull{matchesUsb(it,target)}?.let { d->
        if(!u.hasPermission(d))entries.add("Allow USB printer" to {
          val intent=PendingIntent.getBroadcast(a,832,Intent(ctx.packageName+".USB").setPackage(ctx.packageName),PendingIntent.FLAG_IMMUTABLE)
          u.requestPermission(d,intent)
        })
      }}

      entries.add("Print test ticket" to { worker.execute {
        runCatching{ connect(address){send->send(("HotelQR Staff - "+role.substringBefore('|')+" smoke test\n\n\n").toByteArray())} }
          .onSuccess{toast("Test sent")}.onFailure{toast("Check the printer connection")}
      }; Unit })
      AlertDialog.Builder(a).setTitle("QR Admin · "+address).setItems(entries.map{tr(it.first)}.toTypedArray()){_,i->entries[i].second()}.show()
      return@runOnUiThread
    }
    if(android.os.Build.MANUFACTURER.contains("sunmi",true)||android.os.Build.BRAND.contains("sunmi",true))
      entries.add("SUNMI · ESC/POS" to { choose(a,"sunmi",role) })
    entries.add("System print dialog" to { prefs.edit().clear().apply() })
    entries.add("Discover network printers" to { discover(a,role) })
    entries.add("Network printer · enter IP address" to {
      val input = EditText(a).apply { hint="192.168.1.50:9100"; setSingleLine() }
      AlertDialog.Builder(a).setTitle(tr("Local ESC/POS printer")).setView(input)
        .setPositiveButton(tr("Continue")) { _,_ ->
          val text = input.text.toString().trim()
          val ip = text.substringBefore(':').split('.').mapNotNull{ it.toIntOrNull() }
          val port = text.substringAfter(':',"9100").toIntOrNull()
          if(ip.size==4 && port!=null && port in 1..65535 && ip.all{it in 0..255} &&
            (ip[0]==10 || (ip[0]==192 && ip[1]==168) || (ip[0]==172 && ip[1] in 16..31)))
            choose(a,"lan:"+ip.joinToString(".")+":"+port,role)
          else toast("Enter a private IPv4 address and printer port.")
        }.setNegativeButton(tr("Cancel"),null).show()
      Unit
    })
    if(address.isNotEmpty()){
      val backup=prefs.getString("backup","").orEmpty()
      if(backup.isEmpty()){
        val locals=mutableListOf<String>()
        runCatching { bluetooth?.bondedDevices?.forEach { locals.add("bt:"+it.address) } }
        usb?.let{u->u.deviceList.values.filter{interfaceFor(it)!=null && u.hasPermission(it)}.forEach{locals.add(usbId(it))}}
        if(Build.MANUFACTURER.contains("sunmi",true)||Build.BRAND.contains("sunmi",true)) locals.add("sunmi")
        locals.distinct().filter{it!=address}.forEach{target->
          entries.add("Backup · "+target+" · same roll only" to {prefs.edit().putString("backup",target).apply();Unit})
        }
      }
      entries.add((if(backup.isEmpty()) "Set backup LAN printer · same paper and model" else "Remove backup · "+backup) to {
        if(backup.isNotEmpty())prefs.edit().remove("backup").apply() else {
          val field=EditText(a).apply {hint="192.168.1.51:9100";setSingleLine()}
          AlertDialog.Builder(a).setTitle(tr("Fallback only before any data is sent")).setView(field)
            .setPositiveButton(tr("Save")){_,_->
              val input=field.text.toString().trim()
              val ip=input.substringBefore(':').split('.').map{it.toIntOrNull()?:-1}
              val port=input.substringAfter(':',"9100").toIntOrNull()
              val addr="lan:"+ip.joinToString(".")+":"+port
              if(ip.size==4 && port!=null && port in 1..65535 && ip.all{it in 0..255} && addr!=address &&
                (ip[0]==10 || (ip[0]==192 && ip[1]==168) || (ip[0]==172 && ip[1] in 16..31)))
                  prefs.edit().putString("backup",addr).apply()
              else toast("Enter a different private IPv4 address and printer port.")
            }.setNegativeButton(tr("Cancel"),null).show()
        }
        Unit
      })
    }
    val requiresPermission = Build.VERSION.SDK_INT>=31 && ctx.checkSelfPermission("android.permission.BLUETOOTH_CONNECT")!=0
    if(requiresPermission) entries.add("Allow Bluetooth, then reopen this list" to {
      a.requestPermissions(arrayOf("android.permission.BLUETOOTH_CONNECT"),831)
    }) else {
      runCatching { bluetooth?.bondedDevices?.forEach { b ->
        entries.add("Bluetooth · ${b.name} · ${b.address}" to { choose(a,"bt:"+b.address,role) })
      }}
    }
    entries.add("Pair a Bluetooth printer" to { a.startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) })
    usb?.let { usb -> usb.deviceList.values.forEach { d ->
      if(interfaceFor(d)!=null) entries.add("USB · ${(d.productName ?: "Printer")+" · "+d.deviceName+" · "+usbId(d).takeLast(6)}" to {
        if(usb.hasPermission(d)) {
          val selected=usbId(d)
          if(usb.deviceList.values.count{matchesUsb(it,selected)}==1) choose(a,selected,role)
          else toast("Identical printers without distinct serial numbers. Connect just one.")
        } else {
          val intent=PendingIntent.getBroadcast(a,832,Intent(ctx.packageName+".USB").setPackage(ctx.packageName),PendingIntent.FLAG_IMMUTABLE)
          usb.requestPermission(d,intent)
          toast("Approve the printer and select it again.")
        }
      })
    }
    }
    if(address.isNotEmpty()){
      val maxDots=prefs.getInt("width",384)
      val currentDots=prefs.getInt("dots",maxDots)
      entries.add("Calibrate printable width · $currentDots dots" to {
        val widths=listOf(maxDots,maxDots-16,maxDots-32,maxDots-64).distinct()
        AlertDialog.Builder(a).setTitle(tr("Printable area · roll unchanged"))
          .setItems(widths.map{"$it dots · "+(it/8.0)+" mm"}.toTypedArray()){_,n->
            prefs.edit().putInt("dots",widths[n]).apply()
            toast("Print a test ticket. Both edges should be visible.")
          }.show()
      })
      entries.add("Print test ticket" to { worker.execute {
        runCatching{ connect(address){send->send("\u001b@HotelQR Staff\nPrinter test - $currentDots dots\n".toByteArray())
            val columns=currentDots/8
            val guide=ByteArray(8+columns*24)
            byteArrayOf(29,118,48,0,columns.toByte(),0,24,0).copyInto(guide)
            for(row in 0 until 24) for(col in 0 until columns) if(row<2||row>=22||col==0||col==columns-1||col%10==0) guide[8+row*columns+col]=(-1).toByte()
            send(guide)
            send("\nCheck left and right edges\n\n\n".toByteArray())} }
          .onSuccess{toast("Test sent")}.onFailure{toast("Check the printer connection")}
      }; Unit })
      entries.add((if(prefs.getBoolean("silent",false)) "Ask before printing" else "Enable silent printing") to {
        if(!prefs.getBoolean("silent",false) && (!qualified(prefs,false) || (!prefs.getString("backup","").isNullOrEmpty() && !qualified(prefs,true)))) toast("Calibrate and confirm each printer in Print centre first.")
        else prefs.edit().putBoolean("silent",!prefs.getBoolean("silent",false)).apply()
      })
    }
    AlertDialog.Builder(a).setTitle(tr(role.substringBefore('|').replaceFirstChar{it.uppercase()})+" · "+address.ifEmpty{tr("System")})
      .setItems(entries.map{tr(it.first)}.toTypedArray()){_,i->runCatching{entries[i].second()}.onFailure{toast("Device unavailable")}}
      .setNegativeButton(tr("Close"),null).show()
    Unit
  }

  }
  private fun choose(a:Activity,to:String,role:String){
    val prefs=profile(role)
    AlertDialog.Builder(a).setTitle(tr("ESC/POS raster width"))
      .setItems(arrayOf("58 mm · 384 dots","76 mm · 512 dots","80 mm · 576 dots","Xprinter XP-80 · 80 mm · 576 dots")){_,i->
        prefs.edit().putString("address",to).remove("backup").remove("dots").remove("weight").remove("cut").putInt("width",listOf(384,512,576,576)[i]).putBoolean("xp80",i==3).putBoolean("silent",false).apply()
        toast("Printer saved. Print a test from Printer settings.")
      }.show()
  }
  private fun usbModel(d:UsbDevice)="usb:${d.vendorId}:${d.productId}"
  private fun usbId(d:UsbDevice):String{
    val serial=runCatching{ d.serialNumber?.trim() }.getOrNull()
    if(serial.isNullOrEmpty())return usbModel(d)
    val digest=java.security.MessageDigest.getInstance("SHA-256").digest(serial.toByteArray())
    return usbModel(d)+":"+digest.take(8).joinToString(""){"%02x".format(it)}
  }
  private fun matchesUsb(d:UsbDevice,target:String):Boolean{
    if(target==usbModel(d))return true // legacy profile, only safe with a single matching device
    return target==usbId(d)
  }
  private fun interfaceFor(d:UsbDevice)=(0 until d.interfaceCount).map{d.getInterface(it)}.firstOrNull{it.interfaceClass==UsbConstants.USB_CLASS_PRINTER}
  // Serialize the physical device, including tests and failover from other stations.
  private val transports=Executors.newFixedThreadPool(3)
  private val locks=Array(64){Any()}
  private fun deviceLock(target:String)=locks[Math.floorMod(
    (if(target.startsWith("usb:")) "usb" else target.lowercase()).hashCode(),locks.size)]
  private fun connect(target:String,job:((ByteArray)->Unit)->Unit)=synchronized(deviceLock(target)){
    sendToDevice(target,job)
  }
  private fun sendToDevice(target:String,job:((ByteArray)->Unit)->Unit){
    when(target.substringBefore(':')){
      "sunmi" -> sunmi { printer ->
        job { bytes ->
          val result=CountDownLatch(1)
          var accepted=false
          printer.sendRAWData(bytes,object:InnerResultCallback(){
            override fun onRunResult(ok:Boolean){accepted=ok;result.countDown()}
            override fun onReturnString(text:String?){}
            override fun onRaiseException(code:Int,text:String?){result.countDown()}
            override fun onPrintResult(code:Int,text:String?){}
          })
          check(result.await(8,TimeUnit.SECONDS) && accepted)
        }
      }
      "lan" -> Socket().use{sock->
        sock.connect(InetSocketAddress(target.split(':')[1],target.substringAfterLast(':').toInt()),4500)
        sock.soTimeout=450
        val state=deviceState(sock)
        if(state=="Paper out" || state=="Cover open" || state.startsWith("Offline"))throw PrinterBlocked(state)
        // Keep the socket alive until the peer has drained the last raster strip
        // and cut command. A completed write only queues bytes in the local TCP stack.
        sock.tcpNoDelay=true
        sock.setSoLinger(true,3)
        val out=sock.getOutputStream()
        job{out.write(it)}
        out.flush()
        sock.shutdownOutput()
        // Some raw printers leave the read side open indefinitely. They cannot
        // confirm physical output, so a timeout is still only a submission.
        sock.soTimeout=1500
        try {
          val input=sock.getInputStream()
          val until=android.os.SystemClock.elapsedRealtime()+1500
          while(android.os.SystemClock.elapsedRealtime()<until && input.read()>=0) {}
        } catch (_:java.net.SocketTimeoutException) { /* raw printer */ }
      }
      "bt" -> {
        val b=requireNotNull(bluetooth).getRemoteDevice(target.substringAfter(':'))
        b.createRfcommSocketToServiceRecord(UUID.fromString("00001101-0000-1000-8000-00805f9b34fb")).use{sock->
          sock.connect();val out=sock.outputStream;job{out.write(it)};out.flush()
        }
      }
      "usb" -> {
        val usb=requireNotNull(usb)
        val d=usb.deviceList.values.single{matchesUsb(it,target)}
        val iface=requireNotNull(interfaceFor(d))
        val ep=(0 until iface.endpointCount).map{iface.getEndpoint(it)}.first{it.type==UsbConstants.USB_ENDPOINT_XFER_BULK && it.direction==UsbConstants.USB_DIR_OUT}
        val connection=requireNotNull(usb.openDevice(d))
        try{
          check(connection.claimInterface(iface,true))
          job{bytes->
            var pos=0
            while(pos<bytes.size){
              val sent=connection.bulkTransfer(ep,bytes,pos,minOf(8192,bytes.size-pos),5000)
              check(sent>0);pos+=sent
            }
          }
        }finally{connection.releaseInterface(iface);connection.close()}
      }
      else -> error("No printer")
    }
  }

  // Android may request the PDF repeatedly after print() returns. Open it before
  // resolving the JS promise so the caller can safely unlink its private file.
  private fun cachedPdf(uri:String):File{
    val parsed=Uri.parse(uri)
    require(parsed.scheme=="file")
    val file=File(requireNotNull(parsed.path)).canonicalFile
    require(file.startsWith(ctx.cacheDir.canonicalFile) && file.isFile)
    file.inputStream().use{ require(it.readNBytesCompat().contentEquals("%PDF-".toByteArray())) }
    return file
  }

  private fun FileInputStream.readNBytesCompat()=ByteArray(5).also{check(read(it)==5)}

  @ReactMethod fun savePdf(uri:String,promise:Promise){
    worker.execute{
      try{
        check(Build.VERSION.SDK_INT>=29)
        val file=cachedPdf(uri)
        val resolver=ctx.contentResolver
        val name="HotelQR-"+System.currentTimeMillis()+".pdf"
        val data=android.content.ContentValues().apply{
          put("_display_name",name)
          put("mime_type","application/pdf")
          put("is_pending",1)
        }
        val dest=requireNotNull(resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI,data))
        try{
          val expected=java.security.MessageDigest.getInstance("SHA-256")
          val actual=java.security.MessageDigest.getInstance("SHA-256")
          val fd=requireNotNull(resolver.openFileDescriptor(dest,"w"))
          android.os.ParcelFileDescriptor.AutoCloseOutputStream(fd).use{out->
            val n=java.security.DigestInputStream(file.inputStream(),expected).use{it.copyTo(out)}
            check(n>0 && n==file.length())
            out.flush()
            out.fd.sync()
          }
          requireNotNull(resolver.openInputStream(dest)).use{input->
            val buffer=ByteArray(16384)
            while(true){
              val n=input.read(buffer)
              if(n<0)break
              actual.update(buffer,0,n)
            }
          }
          check(java.security.MessageDigest.isEqual(expected.digest(),actual.digest()))
          data.clear(); data.put("is_pending",0)
          check(resolver.update(dest,data,null,null)>0)
        }catch(e:Exception){resolver.delete(dest,null,null);throw e}
        promise.resolve(name)
      }catch(e:Exception){promise.reject("SAVE_PDF","Use Share PDF to save on this device.",e)}
    }
  }

  private val inDialog=java.util.concurrent.atomic.AtomicBoolean()
  @ReactMethod fun systemPrint(uri: String, promise: Promise) {
    if(!inDialog.compareAndSet(false,true)){
      promise.reject("PRINT_BUSY","Finish the open print dialog first.")
      return
    }
    worker.execute { openPdf(uri,promise) }
  }
  private fun openPdf(uri:String,promise:Promise){
    val source: FileInputStream
    val media: PrintAttributes.MediaSize
    val count:Int
    val lengths=mutableListOf<Int>()
    try {
      val file=cachedPdf(uri)
      val geometry=PdfRenderer(ParcelFileDescriptor.open(file,ParcelFileDescriptor.MODE_READ_ONLY)).use{ doc->
        for(i in 0 until doc.pageCount)doc.openPage(i).use{lengths.add(it.height)}
        doc.openPage(0).use{Triple(it.width*1000/72,it.height*1000/72,doc.pageCount)}
      }
      count=geometry.third
      val w=geometry.first
      val h=geometry.second
      media=listOf(PrintAttributes.MediaSize.ISO_A4,PrintAttributes.MediaSize.NA_LETTER)
        .firstOrNull{kotlin.math.abs(it.widthMils-w)<24 && kotlin.math.abs(it.heightMils-h)<24}
        ?: PrintAttributes.MediaSize("hotelqr-$w-$h","HotelQR "+((w*25.4/1000)+0.5).toInt()+" mm",w,h)
      source=FileInputStream(file)
    } catch (e: Exception) {
      inDialog.set(false)
      promise.reject("PRINT_FILE", "Unable to open the PDF. Download it again.", e)
      return
    }
    UiThreadUtil.runOnUiThread {
      try {
        val activity = requireNotNull(ctx.currentActivity)
        check(!activity.isFinishing && !activity.isDestroyed)
        val printer = requireNotNull(activity.getSystemService(PrintManager::class.java))
        val attributes = PrintAttributes.Builder().setMediaSize(media).setMinMargins(PrintAttributes.Margins.NO_MARGINS).build()
        val adapter=PdfJob(source,count,media.widthMils,lengths)
        val job=checkNotNull(printer.print("HotelQR", adapter, attributes))
        val stop=android.os.SystemClock.elapsedRealtime()+180000
        val main=android.os.Handler(android.os.Looper.getMainLooper())
        main.post(object:Runnable{
          override fun run(){
            try{
              when{
                job.isCancelled || (adapter.finished && !job.isQueued && !job.isStarted && !job.isBlocked && !job.isCompleted && !job.isFailed && !adapter.written) -> promise.reject("CANCELLED","Print cancelled")
                job.isFailed -> promise.reject("SYSTEM_FAILED","Android print failed")
                job.isCompleted -> promise.resolve("completed")
                android.os.SystemClock.elapsedRealtime()>=stop -> promise.resolve("unconfirmed")
                else -> main.postDelayed(this,800)
              }
            }catch(e:Exception){promise.resolve("unconfirmed")}
          }
        })
      } catch (e: Exception) {
        inDialog.set(false)
        runCatching { source.close() }
        promise.reject("PRINT_UNAVAILABLE", "Cannot open Android printing. Enable a print service or use Share PDF.", e)
        return@runOnUiThread
      }
    }
  }

  private inner class PdfJob(private val source: FileInputStream,private val count:Int,private val width:Int,private val lengths:List<Int>) : PrintDocumentAdapter() {
    @Volatile var finished=false
    @Volatile var written=false
    @Volatile private var plan=Pair<PrintAttributes?,List<Pair<Int,Int>>>(null, lengths.indices.map{it to 0})
    override fun onLayout(
      old: PrintAttributes?, new: PrintAttributes?, signal: CancellationSignal,
      result: LayoutResultCallback, extras: Bundle?
    ) {
      if(signal.isCanceled || finished){result.onLayoutCancelled();return}
      // Preserve the supplied document on compatible media. Some drivers silently
      // substitute Letter for a receipt. Place it at physical size on larger paper.
      val selected=new?.mediaSize?.widthMils ?: width
      val mismatch=width<4200 && kotlin.math.abs(selected-width)>80
      if(mismatch && selected<width-80){
        result.onLayoutFailed("Choose paper at least "+((width*25.4/1000)+0.5).toInt()+" mm wide or use the hotel thermal printer.")
        return
      }
      // The print framework requests output page numbers, including any continuation sheets.
      val available=((new?.mediaSize?.heightMils ?: 0)-(new?.minMargins?.topMils?:0)-(new?.minMargins?.bottomMils?:0))*72/1000
      val split=width<4200 && available>0 && lengths.any{it>available+1}
      if(split && available<72){result.onLayoutFailed("Select a longer page");return}
      val segments=lengths.flatMapIndexed{i,h->
        if(split && h>available+1) (0 until h step available).map{i to it} else listOf(i to 0)
      }
      plan=(if(mismatch||split)new else null) to segments
      if(mismatch && old?.mediaSize!=new?.mediaSize)
        toast("Different paper selected. Check the preview or choose the correct roll.")
      result.onLayoutFinished(
        PrintDocumentInfo.Builder("HotelQR.pdf").setPageCount(segments.size).setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).build(),
        old != new
      )
    }

    override fun onWrite(
      pages: Array<out PageRange>, destination: ParcelFileDescriptor,
      signal: CancellationSignal, result: WriteResultCallback
    ) {
      // Only the Android write callback owns completion here. The React Native
      // caller observes the separate Android spooler outcome.
      val (layout,segments)=plan
      Thread({
        val selected=segments.indices.filter{i->pages.any{i>=it.start && i<=it.end}}
        val copied = runCatching {
          ParcelFileDescriptor.AutoCloseOutputStream(destination).use { output ->
            synchronized(source) {
              check(selected.isNotEmpty())
              if(selected.size!=segments.size || layout!=null){
                // Use a duplicate descriptor, since the calling screen may have unlinked the cache file.
                PdfRenderer(ParcelFileDescriptor.dup(source.fd)).use{doc->
                  val pdf=android.graphics.pdf.PdfDocument()
                  try{
                    for(i in selected){
                      if(signal.isCanceled || finished) break
                      val (index,offset)=segments[i]
                      doc.openPage(index).use{page->
                        val availablePt=layout?.mediaSize?.let{(it.heightMils-(layout.minMargins?.topMils?:0)-(layout.minMargins?.bottomMils?:0))*72/1000} ?: page.height
                        val heightPt=if(width<4200 && page.height>availablePt+1)minOf(page.height-offset,availablePt) else page.height
                        // Bound total allocation for drivers retaining raster pages.
                        val scale=minOf(3.0,kotlin.math.sqrt(minOf(3000000.0,12000000.0/selected.size)/page.width/heightPt))
                        check(scale>=1.0){"Use direct printing or a smaller page range"}
                        val bitmap=Bitmap.createBitmap(maxOf(1,(page.width*scale).toInt()),maxOf(1,(heightPt*scale).toInt()),Bitmap.Config.ARGB_8888)
                        try{
                          bitmap.eraseColor(android.graphics.Color.WHITE)
                          val matrix=android.graphics.Matrix().apply{
                            setScale(scale.toFloat(),scale.toFloat())
                            postTranslate(0f,-offset*scale.toFloat())
                          }
                          page.render(bitmap,null,matrix,PdfRenderer.Page.RENDER_MODE_FOR_PRINT)
                          val target=layout?.mediaSize
                          val w=target?.let{it.widthMils*72/1000}?:page.width
                          val h=target?.let{it.heightMils*72/1000}?:heightPt
                          val margins=layout?.minMargins
                          val x=(margins?.leftMils?:0)*72/1000
                          val y=(margins?.topMils?:0)*72/1000
                          val room=w-x-(margins?.rightMils?:0)*72/1000
                          val available=h-y-(margins?.bottomMils?:0)*72/1000
                          val factor=minOf(1f,room.toFloat()/page.width,available.toFloat()/heightPt)
                          if(width<4200) check(factor>=0.98f){"Choose a longer roll or print directly"}
                          check(factor>=0.7f){"Paper too small"}
                          val left=x+(room-page.width*factor)/2
                          val out=pdf.startPage(android.graphics.pdf.PdfDocument.PageInfo.Builder(w,h,i+1).create())
                          try{out.canvas.drawBitmap(bitmap,null,android.graphics.RectF(left,y.toFloat(),left+page.width*factor,y+heightPt*factor),android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG))}
                          finally{pdf.finishPage(out)}
                        }finally{bitmap.recycle()}
                      }
                    }
                    if(!signal.isCanceled)pdf.writeTo(output)
                  }finally{pdf.close()}
                }
              }else{
              source.channel.position(0)
              val buffer = ByteArray(32 * 1024)
              while (!signal.isCanceled && !finished) {
                val count = source.read(buffer)
                if (count < 0) break
                output.write(buffer, 0, count)
              }
              }
            }
          }
        }
        when {
          signal.isCanceled || finished -> result.onWriteCancelled()
          copied.isFailure -> result.onWriteFailed("Choose matching paper, fewer pages or direct printing.")
          else -> { written=true; result.onWriteFinished(if(selected.size==segments.size)arrayOf(PageRange.ALL_PAGES) else selected.map{PageRange(it,it)}.toTypedArray()) }
        }
      }, "HotelQR-PDF").start()
    }

    override fun onFinish() {
      finished=true
      inDialog.set(false)
      // No blocking the activity thread while a driver cancels a write.
      worker.execute{ synchronized(source){ runCatching { source.close() } } }
      super.onFinish()
    }
  }

  // Render only the selected page. No guest document is left in shared storage.
  @ReactMethod fun preview(pdf:String,index:Int,promise:Promise) {
    worker.execute {
      try {
        val temp=File.createTempFile("preview",".pdf",ctx.cacheDir)
        try {
          temp.writeBytes(Base64.decode(pdf.substringAfter(','),Base64.DEFAULT))
          PdfRenderer(ParcelFileDescriptor.open(temp,ParcelFileDescriptor.MODE_READ_ONLY)).use { doc ->
            doc.openPage(index).use { page ->
              val w=minOf(960,6000*page.width/page.height).coerceAtLeast(1)
              val h=(page.height*w/page.width).coerceAtLeast(1)
              val bitmap=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888)
              try {
                bitmap.eraseColor(Color.WHITE)
                page.render(bitmap,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                val bytes=ByteArrayOutputStream()
                bitmap.compress(Bitmap.CompressFormat.PNG,100,bytes)
                promise.resolve(Arguments.createMap().apply {
                  putInt("pages",doc.pageCount)
                  putDouble("aspect",w.toDouble()/h)
                  putString("uri","data:image/png;base64,"+Base64.encodeToString(bytes.toByteArray(),Base64.NO_WRAP))
                })
              } finally { bitmap.recycle() }
            }
          }
        } finally { temp.delete() }
      } catch(e:Exception){promise.reject("PREVIEW","Unable to preview this document.",e)}
    }
  }
  private class RollMismatch(message:String):Exception(message)
  @ReactMethod fun direct(pdf:String,promise:Promise)=directFor("receipt",pdf,promise)
  @ReactMethod fun directFor(role:String,pdf:String,promise:Promise){
    val prefs=profile(role)
    val address=prefs.getString("address","").orEmpty()
    val width=prefs.getInt("width",384)
    val routeSnapshot=prefs.all
    val silent=prefs.getBoolean("silent",false) && qualified(prefs,false) &&
      (prefs.getString("backup","").isNullOrBlank() || qualified(prefs,true))
    if(address.isEmpty()){promise.resolve(false);return}
    val run=Runnable{transports.execute{
      try{
        val temp=File.createTempFile("receipt",".pdf",ctx.cacheDir)
        try{
          check(routeSnapshot==prefs.all){"Printer settings changed. Review the route."}
          temp.writeBytes(Base64.decode(pdf.substringAfter(','),Base64.DEFAULT))
          PdfRenderer(ParcelFileDescriptor.open(temp,ParcelFileDescriptor.MODE_READ_ONLY)).use{doc->
            val maxDots=width
            // Check every page before opening the printer, including long multi-page jobs.
            val mm=when(width){384->58;512->76;576->80;else->error("Unsupported width")}
            for(i in 0 until doc.pageCount) doc.openPage(i).use { page ->
              val sourceMm=page.width*25.4/72
              if(sourceMm>100){promise.resolve(false);return@execute}
              // Shared receipt templates use a 72 mm printable canvas on both wide rolls.
              val source=listOf(58,72,76,80).firstOrNull{kotlin.math.abs(sourceMm-it)<=0.6}
              if(source==null || (source!=mm && !(mm>=76 && source==72) && !(mm==80 && source==76)))
                throw RollMismatch("This printer uses $mm mm paper. Match the document width in QR Admin or use system printing.")
            }
            val backup=prefs.getString("backup","").orEmpty()
            // Validate all page lengths before even initializing a thermal printer.
            for(i in 0 until doc.pageCount) doc.openPage(i).use{ page ->
              require(page.height.toLong()*maxDots/page.width<=240000){"Page exceeds printer length"}
            }
            var started=false
            fun transmit(second:Boolean,write:(ByteArray)->Unit){
              check(routeSnapshot==prefs.all)
              val key=if(second)"secondary" else ""
              val threshold=prefs.getInt(key+"weight",165)*10
              val cut=prefs.getBoolean(key+"cut",true)
              val w=prefs.getInt(key+"dots",width)
              require(w in 320..width && w%8==0)
              started=true
              write(byteArrayOf(27,64))
              write(byteArrayOf(27,74,24)) // 3 mm leading clearance at 203 dpi
              for(i in 0 until doc.pageCount) doc.openPage(i).use{page->
                val h=(page.height.toLong()*w/page.width).toInt().coerceAtLeast(1)
                require(h<=240000)
                // Render a bounded strip, including on long receipts. Never allocate a full-roll bitmap.
                val pixels=IntArray(w*128)
                val bmp=Bitmap.createBitmap(w,128,Bitmap.Config.ARGB_8888)
                try { for(top in 0 until h step 128){
                  val rows=minOf(128,h-top)

                    bmp.eraseColor(Color.WHITE)
                    val scale=w.toFloat()/page.width
                    val transform=android.graphics.Matrix().apply { setScale(scale,scale);postTranslate(0f,-top.toFloat()) }
                    page.render(bmp,null,transform,PdfRenderer.Page.RENDER_MODE_FOR_PRINT)
                    val bytes=ByteArray(8+rows*w/8)
                    byteArrayOf(29,118,48,0,(w/8).toByte(),0,rows.toByte(),0).copyInto(bytes)

                    bmp.getPixels(pixels,0,w,0,0,w,rows)
                    for(j in 0 until w*rows){ val c=pixels[j]
                      if(Color.red(c)*3+Color.green(c)*6+Color.blue(c)<threshold){
                        val k=8+j/8
                        bytes[k]=(bytes[k].toInt() or (128 shr (j%8))).toByte()
                      }
                    }
                    write(bytes)
                  }}finally{bmp.recycle()}
              }
              write(ByteArray(prefs.getInt(if(second)"secondaryFeed" else "primaryFeed",prefs.getInt("feed",3))){10} + if(cut)byteArrayOf(29,86,65,3) else byteArrayOf())
            }
            try { connect(address){transmit(false,it)} } catch(e:Exception) {
              if(started || backup.isEmpty() || !qualified(prefs,true)) throw e
              toast(tr("Printer unavailable. Using backup for")+" "+tr(role.substringBefore('|').replaceFirstChar{it.uppercase()}))
              connect(backup){transmit(true,it)}
            }
          }
        }finally{temp.delete()}
        promise.resolve(true)
      }catch(e:PrinterBlocked){promise.reject("PRINTER_BLOCKED",e.message,e)}
      catch(e:RollMismatch){promise.reject("ROLL_WIDTH",e.message,e)}
      catch(e:Exception){promise.reject("PRINT_FAILED","Check the physical ticket before retrying. Reconnect or select another printer.",e)}
    }}
    if(silent)run.run()
    else UiThreadUtil.runOnUiThread{
      val a=ctx.currentActivity
      if(a==null || a.isFinishing || a.isDestroyed){promise.reject("PRINT_UNAVAILABLE","Open the app and try again.");return@runOnUiThread}
      AlertDialog.Builder(a).setTitle(tr("Print on")+" "+address+"?").setPositiveButton(tr("Print")){_,_->run.run()}
        .setNegativeButton(tr("Cancel")){_,_->promise.reject("CANCELLED","Print cancelled.")}.setOnCancelListener{promise.reject("CANCELLED","Print cancelled.")}.show()
    }
  }
  override fun invalidate(){worker.shutdownNow();transports.shutdown();super.invalidate()}
}

// Keep API 34 framework references isolated from module discovery on older POS devices.
class StaffCredentials(private val ctx:ReactApplicationContext):ReactContextBaseJavaModule(ctx){
  override fun getName()="StaffCredentials"
  @ReactMethod fun ceremony(register:Boolean,json:String,promise:Promise) {
    UiThreadUtil.runOnUiThread {
      val activity=ctx.currentActivity
      if(Build.VERSION.SDK_INT<34 || activity==null)promise.reject("UNAVAILABLE","Use browser sign-in.")
      else runCatching { Credentials34.start(activity,register,json,promise) }.onFailure{
        promise.reject("UNAVAILABLE","Passkeys unavailable. Try browser sign-in.")
      }
    }
  }
}

@android.annotation.TargetApi(34)
private object Credentials34 {
  private const val TYPE="androidx.credentials.TYPE_PUBLIC_KEY_CREDENTIAL"
  private const val PREFIX="androidx.credentials.BUNDLE_KEY_"
  fun start(a:Activity,register:Boolean,json:String,promise:Promise){
    val manager=requireNotNull(a.getSystemService(android.credentials.CredentialManager::class.java))
    val request=Bundle().apply{
      putString(PREFIX+"REQUEST_JSON",json)
      putString(PREFIX+"SUBTYPE","androidx.credentials.BUNDLE_VALUE_SUBTYPE_"+(if(register)"CREATE" else "GET")+"_PUBLIC_KEY_CREDENTIAL_"+(if(register)"REQUEST" else "OPTION"))
      putBoolean(PREFIX+"IS_AUTO_SELECT_ALLOWED",false)
    }
    fun complete(result:String?){
      if(result==null)promise.reject("PASSKEY","Passkey request cancelled or unavailable.")
      else promise.resolve(result)
    }
    if(register){
      val user=org.json.JSONObject(json).getJSONObject("user")
      val data=Bundle(request).apply{putBundle(PREFIX+"REQUEST_DISPLAY_INFO",Bundle().apply{
        putCharSequence(PREFIX+"USER_ID",user.getString("name"))
        putCharSequence(PREFIX+"USER_DISPLAY_NAME",user.optString("displayName"))
      })}
      val req=android.credentials.CreateCredentialRequest.Builder(TYPE,data,request).setIsSystemProviderRequired(false).build()
      manager.createCredential(a,req,null,a.mainExecutor,object:android.os.OutcomeReceiver<android.credentials.CreateCredentialResponse,android.credentials.CreateCredentialException>{
        override fun onResult(result:android.credentials.CreateCredentialResponse)=complete(result.data.getString(PREFIX+"REGISTRATION_RESPONSE_JSON"))
        override fun onError(error:android.credentials.CreateCredentialException)=complete(null)
      })
    }else{
      val option=android.credentials.CredentialOption.Builder(TYPE,request,Bundle(request)).setIsSystemProviderRequired(false).build()
      val req=android.credentials.GetCredentialRequest.Builder(Bundle()).addCredentialOption(option).build()
      manager.getCredential(a,req,null,a.mainExecutor,object:android.os.OutcomeReceiver<android.credentials.GetCredentialResponse,android.credentials.GetCredentialException>{
        override fun onResult(result:android.credentials.GetCredentialResponse)=complete(result.credential.data.getString(PREFIX+"AUTHENTICATION_RESPONSE_JSON"))
        override fun onError(error:android.credentials.GetCredentialException)=complete(null)
      })
    }
  }
}
