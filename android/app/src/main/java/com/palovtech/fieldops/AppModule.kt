package com.palovtech.fieldops

import android.content.Context
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.preferencesDataStoreFile
import androidx.room.Room
import com.palovtech.fieldops.core.api.AuthInterceptor
import com.palovtech.fieldops.core.api.FieldOpsApi
import com.palovtech.fieldops.core.api.FileLinks
import com.palovtech.fieldops.core.api.RetrofitFieldOpsApi
import com.palovtech.fieldops.core.auth.AuthRepository
import com.palovtech.fieldops.core.auth.LocalData
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.db.FieldOpsDatabase
import com.palovtech.fieldops.jobs.JobRepository
import com.palovtech.fieldops.live.LiveConnection
import com.palovtech.fieldops.live.LiveJobs
import com.palovtech.fieldops.live.SocketIoConnection
import com.palovtech.fieldops.push.DeviceRegistration
import com.palovtech.fieldops.push.FcmPushTokens
import com.palovtech.fieldops.push.JobNotifications
import com.palovtech.fieldops.push.PushOff
import com.palovtech.fieldops.push.PushTokens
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
    ): AuthRepository = AuthRepository(api, session, localData, devices)

    @Provides
    @Singleton
    fun database(
        @ApplicationContext context: Context,
    ): FieldOpsDatabase = Room.databaseBuilder(context, FieldOpsDatabase::class.java, "fieldops.db").build()

    @Provides
    @Singleton
    fun jobRepository(
        database: FieldOpsDatabase,
        api: FieldOpsApi,
        clock: Clock,
        @ApplicationContext context: Context,
        links: FileLinks,
    ): JobRepository = JobRepository(database, api, clock, context.filesDir, links)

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
        @ApplicationContext context: Context,
    ): LocalData = PhoneData(jobs, context)
}
