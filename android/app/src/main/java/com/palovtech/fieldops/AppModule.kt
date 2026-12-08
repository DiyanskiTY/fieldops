package com.palovtech.fieldops

import android.content.Context
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.preferencesDataStoreFile
import androidx.room.Room
import androidx.work.WorkManager
import com.palovtech.fieldops.core.api.AuthInterceptor
import com.palovtech.fieldops.core.api.FieldOpsApi
import com.palovtech.fieldops.core.api.FileLinks
import com.palovtech.fieldops.core.api.RetrofitFieldOpsApi
import com.palovtech.fieldops.core.auth.AuthRepository
import com.palovtech.fieldops.core.auth.LocalData
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.db.FieldOpsDatabase
import com.palovtech.fieldops.jobs.JobRepository
import com.palovtech.fieldops.jobs.OutboxWork
import com.palovtech.fieldops.live.LiveConnection
import com.palovtech.fieldops.live.LiveJobs
import com.palovtech.fieldops.live.SocketIoConnection
import com.palovtech.fieldops.push.DeviceRegistration
import com.palovtech.fieldops.push.FcmPushTokens
import com.palovtech.fieldops.push.IncomingPush
import com.palovtech.fieldops.push.JobNotifications
import com.palovtech.fieldops.push.PushOff
import com.palovtech.fieldops.push.PushTokens
import com.palovtech.fieldops.shift.FusedLocationSource
import com.palovtech.fieldops.shift.LocationSource
import com.palovtech.fieldops.shift.ShiftTracker
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import okhttp3.OkHttpClient
import java.time.Clock
import java.util.concurrent.TimeUnit
import javax.inject.Qualifier
import javax.inject.Singleton

/** Work that outlives a screen (a push that refreshes the jobs, live updates, storing a rejected token). */
@Qualifier
@Retention(AnnotationRetention.BINARY)
annotation class ApplicationScope

@Module
@InstallIn(SingletonComponent::class)
object AppModule {
    @Provides
    @Singleton
    fun clock(): Clock = Clock.systemDefaultZone()

    @Provides
    @Singleton
    @ApplicationScope
    fun applicationScope(): CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    @Provides
    @Singleton
    fun session(
        @ApplicationContext context: Context,
        clock: Clock,
        @ApplicationScope scope: CoroutineScope,
    ): Session =
        Session(PreferenceDataStoreFactory.create { context.preferencesDataStoreFile("session") }, clock, scope)

    @Provides
    @Singleton
    fun httpClient(session: Session): OkHttpClient =
        OkHttpClient
            .Builder()
            .addInterceptor(AuthInterceptor(session))
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            // Photos go up over mobile data.
            .writeTimeout(60, TimeUnit.SECONDS)
            .build()

    @Provides
    @Singleton
    fun api(client: OkHttpClient): FieldOpsApi = RetrofitFieldOpsApi(BuildConfig.API_URL, client)

    @Provides
    @Singleton
    fun fileLinks(): FileLinks = FileLinks(BuildConfig.API_URL)

    @Provides
    @Singleton
    fun pushTokens(): PushTokens = if (BuildConfig.PUSH_ENABLED) FcmPushTokens else PushOff

    @Provides
    @Singleton
    fun jobNotifications(
        @ApplicationContext context: Context,
    ): JobNotifications = JobNotifications(context)

    @Provides
    @Singleton
    fun deviceRegistration(
        api: FieldOpsApi,
        pushTokens: PushTokens,
    ): DeviceRegistration = DeviceRegistration(api, pushTokens)

    @Provides
    @Singleton
    fun authRepository(
        api: FieldOpsApi,
        session: Session,
        localData: LocalData,
        devices: DeviceRegistration,
        shift: ShiftTracker,
        @ApplicationScope scope: CoroutineScope,
    ): AuthRepository = AuthRepository(api, session, localData, devices, shift, scope)

    @Provides
    @Singleton
    fun database(
        @ApplicationContext context: Context,
    ): FieldOpsDatabase = Room.databaseBuilder(context, FieldOpsDatabase::class.java, "fieldops.db").build()

    @Provides
    @Singleton
    fun outboxWork(
        @ApplicationContext context: Context,
    ): OutboxWork = OutboxWork { WorkManager.getInstance(context) }

    @Provides
    @Singleton
    fun jobRepository(
        database: FieldOpsDatabase,
        api: FieldOpsApi,
        clock: Clock,
        @ApplicationContext context: Context,
        links: FileLinks,
        outbox: OutboxWork,
    ): JobRepository = JobRepository(database, api, clock, context.filesDir, links, outbox)

    @Provides
    @Singleton
    fun shiftTracker(
        @ApplicationContext context: Context,
        api: FieldOpsApi,
        session: Session,
        outbox: OutboxWork,
        clock: Clock,
    ): ShiftTracker =
        ShiftTracker(
            PreferenceDataStoreFactory.create { context.preferencesDataStoreFile("shift") },
            api,
            session,
            outbox,
            clock,
        )

    @Provides
    @Singleton
    fun locationSource(
        @ApplicationContext context: Context,
    ): LocationSource = FusedLocationSource(context)

    @Provides
    @Singleton
    fun incomingPush(
        session: Session,
        notifications: JobNotifications,
    ): IncomingPush = IncomingPush(session, notifications)

    @Provides
    @Singleton
    fun liveConnection(client: OkHttpClient): LiveConnection = SocketIoConnection(BuildConfig.API_URL, client)

    @Provides
    @Singleton
    fun liveJobs(
        session: Session,
        connection: LiveConnection,
        jobs: JobRepository,
        notifications: JobNotifications,
    ): LiveJobs = LiveJobs(session, connection, jobs, notifications)

    /** What sign-in and sign-out clear: everything of the technician's on the phone. */
    @Provides
    fun localData(
        jobs: JobRepository,
        shift: ShiftTracker,
        outbox: OutboxWork,
        @ApplicationContext context: Context,
    ): LocalData = PhoneData(jobs, shift, outbox, context)
}
